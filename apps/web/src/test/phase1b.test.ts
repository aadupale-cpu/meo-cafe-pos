import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase, type MeoCafeDatabase } from '../db/database.ts';
import {
  verifyManagerPin,
  verifyUserPinWithLockout,
} from '../db/repositories/authRepo.ts';
import {
  createOrderWithLines,
  recordCashPayment,
} from '../db/repositories/orderRepo.ts';
import {
  closeShift,
  computeShiftCashSummary,
  openShift,
  recordCashMovement,
} from '../db/repositories/shiftRepo.ts';
import { seedDatabaseIfEmpty } from '../db/seed.ts';
import { exportStoreOrdersCsv } from '../utils/csvExport.ts';

let activeDbs: MeoCafeDatabase[] = [];

function freshDb(): MeoCafeDatabase {
  const db = createDatabase(`test_p1b_${Date.now()}_${Math.random().toString(36).slice(2)}`);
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

describe('Phase 1B — PIN auth, manager gate, shifts, and UTF-8 BOM CSV', () => {
  it('enforces persisted 5-attempt PIN lockout for 60s and unlocks afterward', async () => {
    const db = freshDb();
    await seedDatabaseIfEmpty(db, 10_000);
    const staff = (await db.users.where('role').equals('staff').first())!;
    const t0 = 1_764_600_000_000;

    for (let i = 1; i <= 4; i += 1) {
      const attempt = await verifyUserPinWithLockout(db, {
        userId: staff.id,
        pin: '0000',
        nowMs: t0 + i * 1000,
      });
      expect(attempt.ok).toBe(false);
      expect(attempt.errorCode).toBe('INVALID_PIN');
      expect(attempt.remainingAttempts).toBe(5 - i);
    }

    // 5th failed attempt triggers 60s lockout persisted in auth_lockouts
    const fifth = await verifyUserPinWithLockout(db, {
      userId: staff.id,
      pin: '0000',
      nowMs: t0 + 5000,
    });
    expect(fifth.ok).toBe(false);
    expect(fifth.errorCode).toBe('LOCKED');

    // Even valid PIN is blocked while locked
    const blockedValid = await verifyUserPinWithLockout(db, {
      userId: staff.id,
      pin: '1234',
      nowMs: t0 + 30_000,
    });
    expect(blockedValid.ok).toBe(false);
    expect(blockedValid.errorCode).toBe('LOCKED');

    // After 60s passes, valid PIN succeeds and clears lockout
    const unlocked = await verifyUserPinWithLockout(db, {
      userId: staff.id,
      pin: '1234',
      nowMs: t0 + 66_000,
    });
    expect(unlocked.ok).toBe(true);
    expect(unlocked.user?.id).toBe(staff.id);
    expect(await db.auth_lockouts.get(staff.id)).toBeUndefined();
  });

  it('rejects staff PIN on manager gate and accepts manager/owner PINs', async () => {
    const db = freshDb();
    await seedDatabaseIfEmpty(db, 10_000);
    const store = (await db.stores.toCollection().first())!;

    expect(await verifyManagerPin(db, { storeId: store.id, pin: '1234' })).toBeNull();
    const mgr = await verifyManagerPin(db, { storeId: store.id, pin: '5678' });
    expect(mgr?.role).toBe('manager');
    const owner = await verifyManagerPin(db, { storeId: store.id, pin: '9999' });
    expect(owner?.role).toBe('owner');
  });

  it('reconciles shift expected vs counted cash with sales and petty cash movements', async () => {
    const db = freshDb();
    await seedDatabaseIfEmpty(db, 10_000);
    const store = (await db.stores.toCollection().first())!;
    const staff = (await db.users.where('role').equals('staff').first())!;
    const manager = (await db.users.where('role').equals('manager').first())!;
    const item = (await db.menu_items.toCollection().first())!;

    const shift = await openShift(db, {
      storeId: store.id,
      userId: staff.id,
      openingCashVnd: 500_000,
    });

    const { order } = await createOrderWithLines(db, {
      store_id: store.id,
      shift_id: shift.id,
      opened_by: staff.id,
      lines: [
        {
          item_id: item.id,
          name_snapshot: 'Cà phê sữa đá',
          unit_price_snapshot_vnd: 35_000,
          qty: 2,
        },
      ],
      discount_vnd: 10_000,
      discount_type: 'fixed',
      discount_reason: 'Khách quen',
      discount_approved_by: manager.id,
    });

    // Discount wrote an audit_log row
    expect(await db.audit_logs.count()).toBe(1);

    await recordCashPayment(db, {
      orderId: order.id,
      shiftId: shift.id,
      userId: staff.id,
      tenderedVnd: 100_000,
    });

    await recordCashMovement(db, {
      shiftId: shift.id,
      userId: staff.id,
      kind: 'cash_out',
      amountVnd: 20_000,
      reason: 'Mua đá bi',
    });

    // Expected: 500,000 + 60,000 (70k - 10k discount) - 20,000 = 540,000
    const summary = await computeShiftCashSummary(db, shift.id);
    expect(summary.expectedCashVnd).toBe(540_000);

    const closed = await closeShift(db, {
      shiftId: shift.id,
      closingCashVnd: 535_000,
    });
    expect(closed.varianceVnd).toBe(-5_000);
    expect(closed.shift.expected_cash_vnd).toBe(540_000);
    expect(closed.shift.closing_cash_vnd).toBe(535_000);
  });

  it('exports orders CSV with UTF-8 BOM, exact columns, and intact Vietnamese diacritics', async () => {
    const db = freshDb();
    await seedDatabaseIfEmpty(db, 10_000);
    const store = (await db.stores.toCollection().first())!;
    const staff = (await db.users.where('role').equals('staff').first())!;
    const table = (await db.dining_tables.toCollection().first())!;
    const item = (await db.menu_items.toCollection().first())!;

    const { order } = await createOrderWithLines(db, {
      store_id: store.id,
      table_id: table.id,
      opened_by: staff.id,
      lines: [
        {
          item_id: item.id,
          name_snapshot: 'Bánh quy Chân Mèo Bơ Pháp',
          unit_price_snapshot_vnd: 32_000,
          qty: 2,
          modifiers: [{ name_snapshot: 'Ít đá, thêm sữa', price_delta_snapshot_vnd: 0 }],
        },
      ],
    });

    await recordCashPayment(db, {
      orderId: order.id,
      userId: staff.id,
      tenderedVnd: 100_000,
    });

    const { csv, count } = await exportStoreOrdersCsv(db, store.id, 'vi');
    expect(count).toBe(1);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).trim().split('\r\n');
    expect(lines[0]).toBe(
      'order_id,closed_at,table,staff,line_items,subtotal_vnd,discount_vnd,total_vnd,payment_method',
    );
    expect(lines[1]).toContain('Bánh quy Chân Mèo Bơ Pháp');
    expect(lines[1]).toContain('64000');
    expect(lines[1]).toContain('cash');
  });
});
