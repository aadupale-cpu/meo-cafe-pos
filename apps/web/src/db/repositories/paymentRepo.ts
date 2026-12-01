import {
  AuditLogSchema,
  BankEventSchema,
  OrderSchema,
  PaymentSchema,
  generateMemoCode,
  generateUlid,
  nowUtcIso,
  type BankEvent,
  type Order,
  type Payment,
} from '@meo/shared';
import type { MeoCafeDatabase } from '../database.ts';
import { awardLoyaltyForPaidOrder } from './loyaltyRepo.ts';
import { enqueueOutbox } from './outbox.ts';
import { deductStockForPaidOrder } from './stockRepo.ts';

/**
 * Creates a pending QR transfer payment locally in Dexie (works 100% offline).
 */
export async function createPendingQrPaymentLocal(
  db: MeoCafeDatabase,
  params: {
    orderId: string;
    shiftId?: string | null;
    amountVnd: number;
    memoCode?: string;
    paymentId?: string;
  },
): Promise<Payment> {
  const now = nowUtcIso();
  const payment = PaymentSchema.parse({
    id: params.paymentId ?? generateUlid(),
    order_id: params.orderId,
    shift_id: params.shiftId ?? null,
    method: 'qr_transfer',
    amount_vnd: Math.trunc(params.amountVnd),
    tendered_vnd: null,
    change_vnd: null,
    status: 'pending',
    memo_code: (params.memoCode ?? generateMemoCode('ORD')).toUpperCase(),
    confirm_source: null,
    confirmed_by: null,
    confirmed_at: null,
    manual_reason: null,
    proof_photo_uri: null,
    created_at: now,
  });

  await db.transaction('rw', [db.payments, db.sync_outbox], async () => {
    await db.payments.add(payment);
    await enqueueOutbox(db, 'payment', payment.id, 'insert', payment);
  });

  return payment;
}

/**
 * Applies a server-confirmed (auto) QR payment to local IndexedDB and marks the order paid.
 */
export async function applyAutoConfirmedQrPaymentLocal(
  db: MeoCafeDatabase,
  params: {
    paymentId: string;
    confirmedAt?: string;
  },
): Promise<{ payment: Payment; order: Order | null }> {
  const result = await db.transaction('rw', [db.payments, db.orders, db.sync_outbox], async () => {
    const existing = await db.payments.get(params.paymentId);
    if (!existing) throw new Error(`Payment not found: ${params.paymentId}`);

    const now = params.confirmedAt ?? nowUtcIso();
    const updatedPayment = PaymentSchema.parse({
      ...existing,
      status: 'confirmed',
      confirm_source: 'auto',
      confirmed_at: now,
    });
    await db.payments.put(updatedPayment);
    await enqueueOutbox(db, 'payment', updatedPayment.id, 'update', updatedPayment);

    const order = await db.orders.get(existing.order_id);
    let updatedOrder: Order | null = null;
    if (order && order.status === 'open') {
      updatedOrder = OrderSchema.parse({
        ...order,
        status: 'paid',
        closed_at: now,
        updated_at: now,
      });
      await db.orders.put(updatedOrder);
      await enqueueOutbox(db, 'order', updatedOrder.id, 'update', updatedOrder);
    }

    return { payment: updatedPayment, order: updatedOrder };
  });

  if (result.order) {
    await deductStockForPaidOrder(db, result.order.id);
    await awardLoyaltyForPaidOrder(db, result.order.id);
  }
  return result;
}

/**
 * Marks a local QR payment as needs_review (e.g., wrong transfer amount) and stores the bank_event.
 */
export async function markQrPaymentNeedsReviewLocal(
  db: MeoCafeDatabase,
  params: {
    paymentId: string;
    bankEvent?: BankEvent;
  },
): Promise<Payment> {
  return db.transaction('rw', [db.payments, db.bank_events, db.sync_outbox], async () => {
    const existing = await db.payments.get(params.paymentId);
    if (!existing) throw new Error(`Payment not found: ${params.paymentId}`);
    const updated = PaymentSchema.parse({
      ...existing,
      status: 'needs_review',
    });
    await db.payments.put(updated);
    await enqueueOutbox(db, 'payment', updated.id, 'update', updated);

    if (params.bankEvent) {
      const parsedEv = BankEventSchema.parse(params.bankEvent);
      await db.bank_events.put(parsedEv);
    }
    return updated;
  });
}

export async function saveLocalBankEvent(
  db: MeoCafeDatabase,
  event: BankEvent,
): Promise<BankEvent> {
  const parsed = BankEventSchema.parse(event);
  await db.bank_events.put(parsed);
  return parsed;
}

/**
 * Manager manual confirmation for pending / needs_review QR payments.
 * Requires manager ID + reason (+ optional compressed photo) and writes audit_log + sync_outbox.
 */
export async function manualConfirmQrPaymentLocal(
  db: MeoCafeDatabase,
  params: {
    paymentId: string;
    storeId: string;
    managerId: string;
    reason: string;
    proofPhotoUri?: string | null;
  },
): Promise<{ payment: Payment; order: Order | null }> {
  if (!params.reason.trim()) {
    throw new Error('Manual confirmation reason is required');
  }

  const result = await db.transaction(
    'rw',
    [db.payments, db.orders, db.audit_logs, db.sync_outbox],
    async () => {
      const existing = await db.payments.get(params.paymentId);
      if (!existing) throw new Error(`Payment not found: ${params.paymentId}`);

      const now = nowUtcIso();
      const updatedPayment = PaymentSchema.parse({
        ...existing,
        status: 'confirmed',
        confirm_source: 'manual',
        confirmed_by: params.managerId,
        confirmed_at: now,
        manual_reason: params.reason.trim(),
        proof_photo_uri: params.proofPhotoUri ?? null,
      });

      const audit = AuditLogSchema.parse({
        id: generateUlid(),
        store_id: params.storeId,
        user_id: params.managerId,
        action: 'payment.manual_confirm',
        entity: 'payment',
        entity_id: existing.id,
        before_json: JSON.stringify(existing),
        after_json: JSON.stringify(updatedPayment),
        reason: params.reason.trim(),
        created_at: now,
      });

      await db.payments.put(updatedPayment);
      await db.audit_logs.add(audit);
      await enqueueOutbox(db, 'payment', updatedPayment.id, 'update', updatedPayment);
      await enqueueOutbox(db, 'audit_log', audit.id, 'insert', audit);

      const order = await db.orders.get(existing.order_id);
      let updatedOrder: Order | null = null;
      if (order && order.status === 'open') {
        updatedOrder = OrderSchema.parse({
          ...order,
          status: 'paid',
          closed_at: now,
          updated_at: now,
        });
        await db.orders.put(updatedOrder);
        await enqueueOutbox(db, 'order', updatedOrder.id, 'update', updatedOrder);
      }

      return { payment: updatedPayment, order: updatedOrder };
    },
  );

  if (result.order) {
    await deductStockForPaidOrder(db, result.order.id);
    await awardLoyaltyForPaidOrder(db, result.order.id);
  }
  return result;
}

export async function listLocalBankReviewItems(
  db: MeoCafeDatabase,
): Promise<{ bankEvents: BankEvent[]; needsReviewPayments: Payment[] }> {
  const [allEvents, allPayments] = await Promise.all([
    db.bank_events.toArray(),
    db.payments.toArray(),
  ]);
  const bankEvents = allEvents
    .filter((e) => e.match_status === 'unmatched' || e.match_status === 'amount_mismatch')
    .sort((a, b) => b.received_at.localeCompare(a.received_at));

  const needsReviewPayments = allPayments
    .filter((p) => p.status === 'needs_review' || p.status === 'pending')
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  return { bankEvents, needsReviewPayments };
}
