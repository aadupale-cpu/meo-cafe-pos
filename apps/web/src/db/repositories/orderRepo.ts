import {
  AuditLogSchema,
  OrderLineModifierSchema,
  OrderLineSchema,
  OrderSchema,
  PaymentSchema,
  generateUlid,
  nowUtcIso,
  type Order,
  type OrderLine,
  type OrderLineModifier,
  type Payment,
} from '@meo/shared';
import type { MeoCafeDatabase } from '../database.ts';
import { awardLoyaltyForPaidOrder } from './loyaltyRepo.ts';
import { enqueueOutbox } from './outbox.ts';
import { deductStockForPaidOrder } from './stockRepo.ts';

export interface NewOrderLineInput {
  item_id: string;
  name_snapshot: string;
  unit_price_snapshot_vnd: number;
  qty: number;
  note?: string;
  modifiers?: Array<{
    name_snapshot: string;
    price_delta_snapshot_vnd: number;
  }>;
}

export interface CreateOrderInput {
  store_id: string;
  table_id?: string | null;
  shift_id?: string | null;
  customer_id?: string | null;
  opened_by: string;
  lines: NewOrderLineInput[];
  discount_vnd?: number;
  discount_type?: 'none' | 'fixed' | 'percent';
  discount_reason?: string | null;
  discount_approved_by?: string | null;
}

export interface CreatedOrderBundle {
  order: Order;
  lines: OrderLine[];
  modifiers: OrderLineModifier[];
}

/**
 * Creates an order, its snapshotted lines + modifiers, and sync_outbox rows
 * inside a single atomic IndexedDB transaction.
 */
export async function createOrderWithLines(
  db: MeoCafeDatabase,
  input: CreateOrderInput,
): Promise<CreatedOrderBundle> {
  if (input.lines.length === 0) {
    throw new Error('Order must contain at least one line item');
  }

  const now = nowUtcIso();
  const orderId = generateUlid();

  const lines: OrderLine[] = [];
  const modifiers: OrderLineModifier[] = [];
  let subtotal = 0;

  for (const lineInput of input.lines) {
    const lineId = generateUlid();
    let modifierDeltaPerUnit = 0;
    const lineMods: OrderLineModifier[] = [];

    for (const modInput of lineInput.modifiers ?? []) {
      const mod = OrderLineModifierSchema.parse({
        id: generateUlid(),
        order_line_id: lineId,
        name_snapshot: modInput.name_snapshot,
        price_delta_snapshot_vnd: modInput.price_delta_snapshot_vnd,
      });
      modifierDeltaPerUnit += mod.price_delta_snapshot_vnd;
      lineMods.push(mod);
    }

    const line = OrderLineSchema.parse({
      id: lineId,
      order_id: orderId,
      item_id: lineInput.item_id,
      name_snapshot: lineInput.name_snapshot,
      unit_price_snapshot_vnd: lineInput.unit_price_snapshot_vnd,
      qty: lineInput.qty,
      note: lineInput.note ?? '',
      status: 'active',
      created_at: now,
    });

    const unitEffective = Math.max(0, line.unit_price_snapshot_vnd + modifierDeltaPerUnit);
    subtotal += unitEffective * line.qty;
    lines.push(line);
    modifiers.push(...lineMods);
  }

  const discountVnd = Math.min(subtotal, Math.max(0, Math.trunc(input.discount_vnd ?? 0)));
  const order = OrderSchema.parse({
    id: orderId,
    store_id: input.store_id,
    table_id: input.table_id ?? null,
    shift_id: input.shift_id ?? null,
    customer_id: input.customer_id ?? null,
    opened_by: input.opened_by,
    status: 'open',
    opened_at: now,
    closed_at: null,
    subtotal_vnd: subtotal,
    discount_vnd: discountVnd,
    discount_type: input.discount_type ?? (discountVnd > 0 ? 'fixed' : 'none'),
    discount_reason: input.discount_reason ?? null,
    total_vnd: subtotal - discountVnd,
    void_reason: null,
    updated_at: now,
  });

  await db.transaction(
    'rw',
    [db.orders, db.order_lines, db.order_line_modifiers, db.audit_logs, db.sync_outbox],
    async () => {
      await db.orders.add(order);
      await enqueueOutbox(db, 'order', order.id, 'insert', order);

      for (const line of lines) {
        await db.order_lines.add(line);
        await enqueueOutbox(db, 'order_line', line.id, 'insert', line);
      }

      for (const mod of modifiers) {
        await db.order_line_modifiers.add(mod);
        await enqueueOutbox(db, 'order_line_modifier', mod.id, 'insert', mod);
      }

      if (discountVnd > 0 && input.discount_approved_by) {
        const audit = AuditLogSchema.parse({
          id: generateUlid(),
          store_id: order.store_id,
          user_id: input.discount_approved_by,
          action: 'order.discount',
          entity: 'order',
          entity_id: order.id,
          before_json: JSON.stringify({ subtotal_vnd: subtotal, discount_vnd: 0, total_vnd: subtotal }),
          after_json: JSON.stringify({
            subtotal_vnd: subtotal,
            discount_vnd: discountVnd,
            total_vnd: order.total_vnd,
          }),
          reason: input.discount_reason ?? 'Manager discount',
          created_at: now,
        });
        await db.audit_logs.add(audit);
        await enqueueOutbox(db, 'audit_log', audit.id, 'insert', audit);
      }
    },
  );

  return { order, lines, modifiers };
}

/**
 * Voids an order (never hard-deletes) and atomically writes audit_log + sync_outbox.
 */
export async function voidOrder(
  db: MeoCafeDatabase,
  params: { orderId: string; userId: string; reason: string },
): Promise<Order> {
  if (!params.reason.trim()) {
    throw new Error('Void reason is required');
  }

  return db.transaction('rw', [db.orders, db.audit_logs, db.sync_outbox], async () => {
    const existing = await db.orders.get(params.orderId);
    if (!existing) {
      throw new Error(`Order not found: ${params.orderId}`);
    }
    if (existing.status === 'void') {
      return existing;
    }

    const now = nowUtcIso();
    const updated = OrderSchema.parse({
      ...existing,
      status: 'void',
      void_reason: params.reason.trim(),
      closed_at: existing.closed_at ?? now,
      updated_at: now,
    });

    const audit = AuditLogSchema.parse({
      id: generateUlid(),
      store_id: existing.store_id,
      user_id: params.userId,
      action: 'order.void',
      entity: 'order',
      entity_id: existing.id,
      before_json: JSON.stringify(existing),
      after_json: JSON.stringify(updated),
      reason: params.reason.trim(),
      created_at: now,
    });

    await db.orders.put(updated);
    await db.audit_logs.add(audit);
    await enqueueOutbox(db, 'order', updated.id, 'void', updated);
    await enqueueOutbox(db, 'audit_log', audit.id, 'insert', audit);

    return updated;
  });
}

/**
 * Records a confirmed cash payment and marks the order paid in one atomic transaction.
 */
export async function recordCashPayment(
  db: MeoCafeDatabase,
  params: {
    orderId: string;
    shiftId?: string | null;
    userId: string;
    tenderedVnd: number;
  },
): Promise<{ order: Order; payment: Payment }> {
  const result = await db.transaction('rw', [db.orders, db.payments, db.sync_outbox], async () => {
    const existing = await db.orders.get(params.orderId);
    if (!existing) {
      throw new Error(`Order not found: ${params.orderId}`);
    }
    if (existing.status !== 'open') {
      throw new Error(`Cannot pay order with status: ${existing.status}`);
    }
    if (params.tenderedVnd < existing.total_vnd) {
      throw new Error('Tendered cash is less than order total');
    }

    const now = nowUtcIso();
    const payment = PaymentSchema.parse({
      id: generateUlid(),
      order_id: existing.id,
      shift_id: params.shiftId ?? existing.shift_id ?? null,
      method: 'cash',
      amount_vnd: existing.total_vnd,
      tendered_vnd: params.tenderedVnd,
      change_vnd: params.tenderedVnd - existing.total_vnd,
      status: 'confirmed',
      memo_code: null,
      confirm_source: 'manual',
      confirmed_by: params.userId,
      confirmed_at: now,
      manual_reason: null,
      proof_photo_uri: null,
      created_at: now,
    });

    const updatedOrder = OrderSchema.parse({
      ...existing,
      status: 'paid',
      closed_at: now,
      updated_at: now,
    });

    await db.payments.add(payment);
    await db.orders.put(updatedOrder);
    await enqueueOutbox(db, 'payment', payment.id, 'insert', payment);
    await enqueueOutbox(db, 'order', updatedOrder.id, 'update', updatedOrder);

    return { order: updatedOrder, payment };
  });

  // Phase 4: automatically deduct recipe stock & award opt-in loyalty points/stamps
  await deductStockForPaidOrder(db, result.order.id);
  await awardLoyaltyForPaidOrder(db, result.order.id);

  return result;
}

export interface OrderWithDetails {
  order: Order;
  lines: Array<OrderLine & { modifiers: OrderLineModifier[] }>;
  payments: Payment[];
}

export async function listRecentOrdersWithDetails(
  db: MeoCafeDatabase,
  storeId: string,
  limit = 40,
): Promise<OrderWithDetails[]> {
  const [orders, allLines, allMods, allPayments] = await Promise.all([
    db.orders.where('store_id').equals(storeId).toArray(),
    db.order_lines.toArray(),
    db.order_line_modifiers.toArray(),
    db.payments.toArray(),
  ]);

  const sorted = orders
    .sort((a, b) => b.opened_at.localeCompare(a.opened_at))
    .slice(0, limit);
  const orderIds = new Set(sorted.map((o) => o.id));

  const modsByLine = new Map<string, OrderLineModifier[]>();
  for (const mod of allMods) {
    const arr = modsByLine.get(mod.order_line_id) ?? [];
    arr.push(mod);
    modsByLine.set(mod.order_line_id, arr);
  }

  const linesByOrder = new Map<string, Array<OrderLine & { modifiers: OrderLineModifier[] }>>();
  for (const line of allLines) {
    if (!orderIds.has(line.order_id)) continue;
    const arr = linesByOrder.get(line.order_id) ?? [];
    arr.push({ ...line, modifiers: modsByLine.get(line.id) ?? [] });
    linesByOrder.set(line.order_id, arr);
  }

  const paymentsByOrder = new Map<string, Payment[]>();
  for (const payment of allPayments) {
    if (!orderIds.has(payment.order_id)) continue;
    const arr = paymentsByOrder.get(payment.order_id) ?? [];
    arr.push(payment);
    paymentsByOrder.set(payment.order_id, arr);
  }

  return sorted.map((order) => ({
    order,
    lines: linesByOrder.get(order.id) ?? [],
    payments: paymentsByOrder.get(order.id) ?? [],
  }));
}

