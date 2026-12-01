import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { generateUlid, nowUtcIso } from '@meo/shared';
import { createDatabase, type MeoCafeDatabase } from '../db/database.ts';
import { createOrderWithLines } from '../db/repositories/orderRepo.ts';
import {
  applyAutoConfirmedQrPaymentLocal,
  createPendingQrPaymentLocal,
  listLocalBankReviewItems,
  manualConfirmQrPaymentLocal,
  markQrPaymentNeedsReviewLocal,
} from '../db/repositories/paymentRepo.ts';
import { seedDatabaseIfEmpty } from '../db/seed.ts';

let activeDbs: MeoCafeDatabase[] = [];

function freshDb(): MeoCafeDatabase {
  const db = createDatabase(`test_p1c_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  activeDbs.push(db);
  return db;
}

afterEach(async () => {
  for (const db of activeDbs) {
    db.close();
    await db.delete();
  }
  activeDbs = [];
});

describe('Phase 1C — Local offline VietQR payments, needs_review & manual confirm', () => {
  it('creates pending QR payment offline and auto-confirms cleanly on webhook match', async () => {
    const db = freshDb();
    await seedDatabaseIfEmpty(db, 10_000);
    const store = (await db.stores.toCollection().first())!;
    const staff = (await db.users.where('role').equals('staff').first())!;
    const item = (await db.menu_items.toCollection().first())!;

    const { order } = await createOrderWithLines(db, {
      store_id: store.id,
      opened_by: staff.id,
      lines: [
        {
          item_id: item.id,
          name_snapshot: item.name_vi,
          unit_price_snapshot_vnd: 55_000,
          qty: 1,
        },
      ],
    });

    const pending = await createPendingQrPaymentLocal(db, {
      orderId: order.id,
      amountVnd: 55_000,
      memoCode: 'ORDQR1234',
    });
    expect(pending.status).toBe('pending');
    expect(pending.memo_code).toBe('ORDQR1234');

    const { payment, order: paidOrder } = await applyAutoConfirmedQrPaymentLocal(db, {
      paymentId: pending.id,
    });
    expect(payment.status).toBe('confirmed');
    expect(payment.confirm_source).toBe('auto');
    expect(paidOrder?.status).toBe('paid');
  });

  it('tracks needs_review mismatch and resolves via Manager manual confirm + audit_log', async () => {
    const db = freshDb();
    await seedDatabaseIfEmpty(db, 10_000);
    const store = (await db.stores.toCollection().first())!;
    const manager = (await db.users.where('role').equals('manager').first())!;
    const item = (await db.menu_items.toCollection().first())!;

    const { order } = await createOrderWithLines(db, {
      store_id: store.id,
      opened_by: manager.id,
      lines: [
        {
          item_id: item.id,
          name_snapshot: item.name_vi,
          unit_price_snapshot_vnd: 79_000,
          qty: 1,
        },
      ],
    });

    const pending = await createPendingQrPaymentLocal(db, {
      orderId: order.id,
      amountVnd: 79_000,
      memoCode: 'ORDMISM99',
    });

    await markQrPaymentNeedsReviewLocal(db, {
      paymentId: pending.id,
      bankEvent: {
        id: generateUlid(),
        provider: 'sepay',
        provider_txn_id: 'TXN-MISM-1',
        amount_vnd: 70_000,
        memo_raw: 'ORDMISM99',
        received_at: nowUtcIso(),
        payload_json: '{}',
        matched_payment_id: pending.id,
        match_status: 'amount_mismatch',
      },
    });

    const review = await listLocalBankReviewItems(db);
    expect(review.needsReviewPayments).toHaveLength(1);
    expect(review.bankEvents).toHaveLength(1);

    const { payment, order: paidOrder } = await manualConfirmQrPaymentLocal(db, {
      paymentId: pending.id,
      storeId: store.id,
      managerId: manager.id,
      reason: 'Guest paid remaining 9k in cash',
    });
    expect(payment.status).toBe('confirmed');
    expect(payment.confirm_source).toBe('manual');
    expect(paidOrder?.status).toBe('paid');
    expect(await db.audit_logs.count()).toBe(1);
  });
});
