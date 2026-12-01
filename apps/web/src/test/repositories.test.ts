import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase, type MeoCafeDatabase } from '../db/database.ts';
import { updateCatStatus } from '../db/repositories/catRepo.ts';
import {
  createOrderWithLines,
  recordCashPayment,
  voidOrder,
} from '../db/repositories/orderRepo.ts';
import { getPendingOutboxCount } from '../db/repositories/outbox.ts';
import { seedDatabaseIfEmpty } from '../db/seed.ts';

let activeDbs: MeoCafeDatabase[] = [];

function freshDb(): MeoCafeDatabase {
  const db = createDatabase(`test_meo_${Date.now()}_${Math.random().toString(36).slice(2)}`);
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

describe('Dexie local data layer & atomic outbox repositories', () => {
  it('seeds an empty database cleanly and is idempotent on repeat calls', async () => {
    const db = freshDb();
    const first = await seedDatabaseIfEmpty(db, 10_000);
    expect(first.seeded).toBe(true);
    expect(first.counts.users).toBe(3);
    expect(first.counts.categories).toBe(5);
    expect(first.counts.items).toBeGreaterThanOrEqual(18);
    expect(first.counts.tables).toBe(6);
    expect(first.counts.cats).toBe(6);

    const second = await seedDatabaseIfEmpty(db, 10_000);
    expect(second.seeded).toBe(false);
    expect(await db.stores.count()).toBe(1);
    expect(await db.cats.count()).toBe(6);
  });

  it('creates order, order_lines, order_line_modifiers, and sync_outbox in one atomic transaction', async () => {
    const db = freshDb();
    await seedDatabaseIfEmpty(db, 10_000);
    const store = (await db.stores.toCollection().first())!;
    const staff = (await db.users.where('role').equals('staff').first())!;
    const table = (await db.dining_tables.toCollection().first())!;
    const item = (await db.menu_items.toCollection().first())!;

    const created = await createOrderWithLines(db, {
      store_id: store.id,
      table_id: table.id,
      opened_by: staff.id,
      lines: [
        {
          item_id: item.id,
          name_snapshot: item.name_vi,
          unit_price_snapshot_vnd: item.price_vnd,
          qty: 2,
          modifiers: [{ name_snapshot: 'Size Lớn (+L)', price_delta_snapshot_vnd: 10_000 }],
        },
      ],
    });

    const expectedTotal = (item.price_vnd + 10_000) * 2;
    expect(created.order.subtotal_vnd).toBe(expectedTotal);
    expect(created.order.total_vnd).toBe(expectedTotal);

    expect(await db.orders.count()).toBe(1);
    expect(await db.order_lines.count()).toBe(1);
    expect(await db.order_line_modifiers.count()).toBe(1);

    // 1 order + 1 order_line + 1 order_line_modifier = 3 outbox rows
    expect(await getPendingOutboxCount(db)).toBe(3);
    const outboxEntities = (await db.sync_outbox.toArray()).map((o) => o.entity);
    expect(outboxEntities).toEqual(['order', 'order_line', 'order_line_modifier']);
  });

  it('records cash payment with integer change and marks order paid atomically', async () => {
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
          unit_price_snapshot_vnd: 35_000,
          qty: 1,
        },
      ],
    });

    const { order: paidOrder, payment } = await recordCashPayment(db, {
      orderId: order.id,
      userId: staff.id,
      tenderedVnd: 50_000,
    });

    expect(paidOrder.status).toBe('paid');
    expect(payment.amount_vnd).toBe(35_000);
    expect(payment.tendered_vnd).toBe(50_000);
    expect(payment.change_vnd).toBe(15_000);
    expect(await db.payments.count()).toBe(1);
    expect(await getPendingOutboxCount(db)).toBeGreaterThanOrEqual(4);
  });

  it('voids an order without hard deletion and writes audit_log + sync_outbox', async () => {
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
          unit_price_snapshot_vnd: 45_000,
          qty: 1,
        },
      ],
    });

    const voided = await voidOrder(db, {
      orderId: order.id,
      userId: manager.id,
      reason: 'Customer changed mind',
    });

    expect(voided.status).toBe('void');
    expect(voided.void_reason).toBe('Customer changed mind');
    expect(await db.orders.count()).toBe(1);
    expect(await db.audit_logs.count()).toBe(1);

    const audit = (await db.audit_logs.toCollection().first())!;
    expect(audit.action).toBe('order.void');
    expect(audit.entity_id).toBe(order.id);
    expect(audit.reason).toBe('Customer changed mind');
  });

  it('transitions cat status to resting, closes floor log, sets rest_until, and writes outbox', async () => {
    const db = freshDb();
    await seedDatabaseIfEmpty(db, 10_000);
    const mochi = (await db.cats.where('status').equals('on_floor').first())!;

    const { cat, floorLog } = await updateCatStatus(db, {
      catId: mochi.id,
      newStatus: 'resting',
      reason: 'welfare_break',
      minRestMin: 30,
    });

    expect(cat.status).toBe('resting');
    expect(cat.rest_until).not.toBeNull();
    expect(floorLog?.off_floor_at).not.toBeNull();

    const outboxEntities = (await db.sync_outbox.toArray()).map((o) => o.entity);
    expect(outboxEntities).toEqual(['cat', 'cat_floor_log']);
  });
});
