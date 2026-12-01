import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase, type MeoCafeDatabase } from '../db/database.ts';
import {
  anonymizeCustomer,
  exportCustomerDataBundle,
  findCustomerByPhone,
  getCustomerSummary,
  registerOptInCustomer,
} from '../db/repositories/loyaltyRepo.ts';
import {
  createOrderWithLines,
  recordCashPayment,
} from '../db/repositories/orderRepo.ts';
import { buildOwnerDashboardReport } from '../db/repositories/reportRepo.ts';
import { startCompanionSession } from '../db/repositories/sessionRepo.ts';
import {
  listIngredientStockSummaries,
  recordStockMovement,
} from '../db/repositories/stockRepo.ts';
import { seedDatabaseIfEmpty } from '../db/seed.ts';

let activeDbs: MeoCafeDatabase[] = [];

function freshDb(): MeoCafeDatabase {
  const db = createDatabase(`test_p4_${Date.now()}_${Math.random().toString(36).slice(2)}`);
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

describe('Phase 4 — Loyalty anonymization, hand-checked item margins, auto stock deduction & Owner report', () => {
  it('anonymizes a customer while preserving append-only loyalty ledger rows and totals', async () => {
    const db = freshDb();
    await seedDatabaseIfEmpty(db, 10_000);
    const store = (await db.stores.toCollection().first())!;
    const staff = (await db.users.where('role').equals('staff').first())!;
    const owner = (await db.users.where('role').equals('owner').first())!;
    const pkg = (await db.menu_items.where('kind').equals('session').first())!;
    const mochi = (await db.cats.where('status').equals('on_floor').first())!;

    const registered = await registerOptInCustomer(db, {
      storeId: store.id,
      displayName: 'Nguyễn Minh Anh',
      phone: '0909 123 456',
      favoriteCatId: mochi.id,
    });
    expect(registered.customer.consent_at).not.toBeNull();

    const found = await findCustomerByPhone(db, store.id, '0909-123-456');
    expect(found?.customer.id).toBe(registered.customer.id);
    expect(found?.favoriteCatIds).toEqual([mochi.id]);

    // Start and pay a companion session linked to this customer -> awards points + 1 session stamp
    const { order } = await startCompanionSession(db, {
      storeId: store.id,
      userId: staff.id,
      customerId: registered.customer.id,
      packageItem: pkg,
      catId: mochi.id,
    });
    await recordCashPayment(db, {
      orderId: order.id,
      userId: staff.id,
      tenderedVnd: order.total_vnd,
    });

    const beforeAnon = (await getCustomerSummary(db, registered.customer.id))!;
    expect(beforeAnon.pointsBalance).toBe(Math.floor(order.total_vnd / 10_000));
    expect(beforeAnon.stampsBalance).toBe(1);

    // Export customer data bundle before anonymization
    const exported = await exportCustomerDataBundle(db, registered.customer.id);
    expect(exported.points_balance).toBe(beforeAnon.pointsBalance);
    expect(exported.stamps_balance).toBe(1);

    // Anonymize customer on request
    const anon = await anonymizeCustomer(db, {
      storeId: store.id,
      customerId: registered.customer.id,
      userId: owner.id,
    });
    expect(anon.display_name).toBe('Anonymous');
    expect(anon.contact).toBeNull();
    expect(anon.anonymized_at).not.toBeNull();

    // Lookup by old phone no longer returns personal record
    expect(await findCustomerByPhone(db, store.id, '0909123456')).toBeNull();

    // Ledger rows and financial totals stay 100% intact!
    const afterLedger = await db.loyalty_ledger.where('customer_id').equals(registered.customer.id).toArray();
    expect(afterLedger).toHaveLength(1);
    expect(afterLedger[0]!.points_delta).toBe(beforeAnon.pointsBalance);
    expect(afterLedger[0]!.stamps_delta).toBe(1);
    const report = await buildOwnerDashboardReport(db, store.id, 'all');
    expect(report.totalSalesVnd).toBe(order.total_vnd);
  });

  it('matches hand-calculated ingredient cost and gross margin for 3 sample items', async () => {
    const db = freshDb();
    await seedDatabaseIfEmpty(db, 10_000);
    const store = (await db.stores.toCollection().first())!;

    const report = await buildOwnerDashboardReport(db, store.id, 'all');
    const byName = new Map(report.itemMargins.map((m) => [m.item.name_vi, m]));

    // 1. Cà phê sữa đá: 35,000 - (22g * 280 + 35ml * 65 = 6,160 + 2,275 = 8,435) = 26,565
    const coffee = byName.get('Cà phê sữa đá')!;
    expect(coffee.ingredientCostVnd).toBe(8_435);
    expect(coffee.marginVnd).toBe(26_565);

    // 2. Kyoto Matcha Latte: 55,000 - (4g * 2,600 + 180ml * 42 = 10,400 + 7,560 = 17,960) = 37,040
    const matcha = byName.get('Kyoto Matcha Latte')!;
    expect(matcha.ingredientCostVnd).toBe(17_960);
    expect(matcha.marginVnd).toBe(37_040);

    // 3. Súp thưởng Ciao Churu: 20,000 - (1 pcs * 8,500) = 11,500
    const churu = byName.get('Súp thưởng Ciao Churu (Đã duyệt)')!;
    expect(churu.ingredientCostVnd).toBe(8_500);
    expect(churu.marginVnd).toBe(11_500);
  });

  it('deducts recipe ingredients on paid sale and immediately updates low-stock list offline', async () => {
    const db = freshDb();
    await seedDatabaseIfEmpty(db, 10_000);
    const store = (await db.stores.toCollection().first())!;
    const staff = (await db.users.where('role').equals('staff').first())!;

    const churuItem = (await db.menu_items.toArray()).find((i) => i.kind === 'treat')!;
    const churuIng = (await db.ingredients.toArray()).find((i) => i.unit === 'pcs')!;

    // Seeded opening stock is 2.5 * 20 = 50 pcs (reorder_level = 20). Reduce by 29 -> 21 pcs (still OK)
    await recordStockMovement(db, {
      ingredientId: churuIng.id,
      qtyDelta: -29,
      reason: 'count_adjust',
    });

    let summaries = await listIngredientStockSummaries(db, store.id);
    let churuSummary = summaries.find((s) => s.ingredient.id === churuIng.id)!;
    expect(churuSummary.balance).toBe(21);
    expect(churuSummary.isLowStock).toBe(false);

    // Sell 2 treats offline -> balance drops from 21 to 19 (<= reorder_level 20 -> LOW STOCK!)
    const { order } = await createOrderWithLines(db, {
      store_id: store.id,
      opened_by: staff.id,
      lines: [
        {
          item_id: churuItem.id,
          name_snapshot: churuItem.name_vi,
          unit_price_snapshot_vnd: churuItem.price_vnd,
          qty: 2,
        },
      ],
    });
    await recordCashPayment(db, {
      orderId: order.id,
      userId: staff.id,
      tenderedVnd: order.total_vnd,
    });

    summaries = await listIngredientStockSummaries(db, store.id);
    churuSummary = summaries.find((s) => s.ingredient.id === churuIng.id)!;
    expect(churuSummary.balance).toBe(19);
    expect(churuSummary.isLowStock).toBe(true);

    const report = await buildOwnerDashboardReport(db, store.id, 'all');
    expect(report.lowStockItems.some((s) => s.ingredient.id === churuIng.id)).toBe(true);
    expect(report.topItems[0]?.qty).toBe(2);
  });
});
