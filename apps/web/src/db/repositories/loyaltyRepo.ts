import {
  AuditLogSchema,
  CustomerSchema,
  LoyaltyLedgerSchema,
  generateUlid,
  nowUtcIso,
  type Customer,
  type FavoriteCat,
  type LoyaltyLedger,
} from '@meo/shared';
import { z } from 'zod';
import type { MeoCafeDatabase } from '../database.ts';
import { enqueueOutbox } from './outbox.ts';

export const LoyaltySettingsSchema = z.object({
  vnd_per_point: z.number().int().positive().default(10_000),
  stamps_per_session: z.number().int().nonnegative().default(1),
});
export type LoyaltySettings = z.infer<typeof LoyaltySettingsSchema>;

export const DEFAULT_LOYALTY_SETTINGS: LoyaltySettings = {
  vnd_per_point: 10_000,
  stamps_per_session: 1,
};

export interface CustomerSummary {
  customer: Customer;
  pointsBalance: number;
  stampsBalance: number;
  favoriteCatIds: string[];
}

export function normalizePhone(raw: string): string {
  return raw.replace(/[^\d+]/g, '');
}

export async function getLoyaltySettings(
  db: MeoCafeDatabase,
  storeId: string,
): Promise<LoyaltySettings> {
  const row = await db.settings.where('[store_id+key]').equals([storeId, 'loyalty']).first();
  if (!row) return DEFAULT_LOYALTY_SETTINGS;
  try {
    return LoyaltySettingsSchema.parse(JSON.parse(row.value_json));
  } catch {
    return DEFAULT_LOYALTY_SETTINGS;
  }
}

export async function findCustomerByPhone(
  db: MeoCafeDatabase,
  storeId: string,
  phone: string,
): Promise<CustomerSummary | null> {
  const target = normalizePhone(phone);
  if (!target) return null;
  const customers = await db.customers.where('store_id').equals(storeId).toArray();
  const match = customers.find(
    (c) => c.anonymized_at === null && c.contact !== null && normalizePhone(c.contact) === target,
  );
  if (!match) return null;
  return getCustomerSummary(db, match.id);
}

export async function getCustomerSummary(
  db: MeoCafeDatabase,
  customerId: string,
): Promise<CustomerSummary | null> {
  const customer = await db.customers.get(customerId);
  if (!customer) return null;
  const [ledger, favs] = await Promise.all([
    db.loyalty_ledger.where('customer_id').equals(customerId).toArray(),
    db.favorite_cats.where('customer_id').equals(customerId).toArray(),
  ]);
  const pointsBalance = ledger.reduce((sum, l) => sum + l.points_delta, 0);
  const stampsBalance = ledger.reduce((sum, l) => sum + l.stamps_delta, 0);
  return {
    customer,
    pointsBalance,
    stampsBalance,
    favoriteCatIds: favs.map((f) => f.cat_id),
  };
}

export async function listActiveCustomers(
  db: MeoCafeDatabase,
  storeId: string,
): Promise<CustomerSummary[]> {
  const [customers, allLedger, allFavs] = await Promise.all([
    db.customers.where('store_id').equals(storeId).toArray(),
    db.loyalty_ledger.toArray(),
    db.favorite_cats.toArray(),
  ]);

  const pointsByCust = new Map<string, number>();
  const stampsByCust = new Map<string, number>();
  for (const row of allLedger) {
    pointsByCust.set(row.customer_id, (pointsByCust.get(row.customer_id) ?? 0) + row.points_delta);
    stampsByCust.set(row.customer_id, (stampsByCust.get(row.customer_id) ?? 0) + row.stamps_delta);
  }

  const favsByCust = new Map<string, string[]>();
  for (const fav of allFavs) {
    const arr = favsByCust.get(fav.customer_id) ?? [];
    arr.push(fav.cat_id);
    favsByCust.set(fav.customer_id, arr);
  }

  return customers
    .filter((c) => c.anonymized_at === null)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((customer) => ({
      customer,
      pointsBalance: pointsByCust.get(customer.id) ?? 0,
      stampsBalance: stampsByCust.get(customer.id) ?? 0,
      favoriteCatIds: favsByCust.get(customer.id) ?? [],
    }));
}

/**
 * Registers an opt-in customer with explicit consent_at timestamp.
 */
export async function registerOptInCustomer(
  db: MeoCafeDatabase,
  input: {
    storeId: string;
    displayName: string;
    phone: string;
    favoriteCatId?: string | null;
  },
): Promise<CustomerSummary> {
  const phone = normalizePhone(input.phone);
  if (!phone || !input.displayName.trim()) {
    throw new Error('Display name and phone number are required');
  }

  const existing = await findCustomerByPhone(db, input.storeId, phone);
  if (existing) return existing;

  const now = nowUtcIso();
  const customer = CustomerSchema.parse({
    id: generateUlid(),
    store_id: input.storeId,
    display_name: input.displayName.trim(),
    contact: phone,
    consent_at: now,
    anonymized_at: null,
    created_at: now,
    updated_at: now,
  });

  await db.transaction('rw', [db.customers, db.favorite_cats, db.sync_outbox], async () => {
    await db.customers.add(customer);
    await enqueueOutbox(db, 'customer', customer.id, 'insert', customer);

    if (input.favoriteCatId) {
      const fav: FavoriteCat = { customer_id: customer.id, cat_id: input.favoriteCatId };
      await db.favorite_cats.put(fav);
      await enqueueOutbox(db, 'favorite_cat', `${fav.customer_id}:${fav.cat_id}`, 'insert', fav);
    }
  });

  return {
    customer,
    pointsBalance: 0,
    stampsBalance: 0,
    favoriteCatIds: input.favoriteCatId ? [input.favoriteCatId] : [],
  };
}

export async function setCustomerFavoriteCat(
  db: MeoCafeDatabase,
  params: { customerId: string; catId: string | null },
): Promise<void> {
  await db.transaction('rw', [db.favorite_cats, db.sync_outbox], async () => {
    await db.favorite_cats.where('customer_id').equals(params.customerId).delete();
    if (params.catId) {
      const fav: FavoriteCat = { customer_id: params.customerId, cat_id: params.catId };
      await db.favorite_cats.put(fav);
      await enqueueOutbox(db, 'favorite_cat', `${fav.customer_id}:${fav.cat_id}`, 'insert', fav);
    }
  });
}

/**
 * Awards loyalty points (per VND spent) and session stamps into append-only loyalty_ledger.
 * Strictly idempotent per orderId.
 */
export async function awardLoyaltyForPaidOrder(
  db: MeoCafeDatabase,
  orderId: string,
): Promise<LoyaltyLedger | null> {
  const order = await db.orders.get(orderId);
  if (!order || order.status !== 'paid' || !order.customer_id) return null;

  const existing = await db.loyalty_ledger.where('order_id').equals(orderId).first();
  if (existing) return existing;

  const [settings, lines, sessions] = await Promise.all([
    getLoyaltySettings(db, order.store_id),
    db.order_lines.where('order_id').equals(orderId).toArray(),
    db.companion_sessions.toArray(),
  ]);

  const lineIds = new Set(lines.map((l) => l.id));
  const sessionCount = sessions.filter((s) => lineIds.has(s.order_line_id)).length;

  const pointsDelta = Math.floor(order.total_vnd / Math.max(1, settings.vnd_per_point));
  const stampsDelta = sessionCount * settings.stamps_per_session;
  if (pointsDelta === 0 && stampsDelta === 0) return null;

  const entry = LoyaltyLedgerSchema.parse({
    id: generateUlid(),
    customer_id: order.customer_id,
    points_delta: pointsDelta,
    stamps_delta: stampsDelta,
    reason: sessionCount > 0 ? 'sale_and_session' : 'sale',
    order_id: order.id,
    created_at: nowUtcIso(),
  });

  await db.transaction('rw', [db.loyalty_ledger, db.sync_outbox], async () => {
    await db.loyalty_ledger.add(entry);
    await enqueueOutbox(db, 'loyalty_ledger', entry.id, 'insert', entry);
  });

  return entry;
}

/**
 * Exports all stored personal data for a customer as portable JSON.
 */
export async function exportCustomerDataBundle(
  db: MeoCafeDatabase,
  customerId: string,
): Promise<Record<string, unknown>> {
  const customer = await db.customers.get(customerId);
  if (!customer) throw new Error('CUSTOMER_NOT_FOUND');
  const [ledger, favs] = await Promise.all([
    db.loyalty_ledger.where('customer_id').equals(customerId).toArray(),
    db.favorite_cats.where('customer_id').equals(customerId).toArray(),
  ]);
  return {
    exported_at: nowUtcIso(),
    customer,
    points_balance: ledger.reduce((s, r) => s + r.points_delta, 0),
    stamps_balance: ledger.reduce((s, r) => s + r.stamps_delta, 0),
    favorite_cat_ids: favs.map((f) => f.cat_id),
    loyalty_ledger: ledger,
  };
}

/**
 * Anonymizes customer personal data on request while preserving append-only ledger rows and totals.
 */
export async function anonymizeCustomer(
  db: MeoCafeDatabase,
  params: { storeId: string; customerId: string; userId: string; reason?: string },
): Promise<Customer> {
  return db.transaction(
    'rw',
    [db.customers, db.favorite_cats, db.audit_logs, db.sync_outbox],
    async () => {
      const existing = await db.customers.get(params.customerId);
      if (!existing) throw new Error('CUSTOMER_NOT_FOUND');

      const now = nowUtcIso();
      const anonymized = CustomerSchema.parse({
        ...existing,
        display_name: 'Anonymous',
        contact: null,
        anonymized_at: now,
        updated_at: now,
      });

      const audit = AuditLogSchema.parse({
        id: generateUlid(),
        store_id: params.storeId,
        user_id: params.userId,
        action: 'customer.anonymize',
        entity: 'customer',
        entity_id: existing.id,
        before_json: JSON.stringify({ id: existing.id, anonymized_at: existing.anonymized_at }),
        after_json: JSON.stringify({ id: anonymized.id, anonymized_at: anonymized.anonymized_at }),
        reason: params.reason ?? 'Customer deletion request',
        created_at: now,
      });

      await db.customers.put(anonymized);
      await db.favorite_cats.where('customer_id').equals(existing.id).delete();
      await db.audit_logs.add(audit);
      await enqueueOutbox(db, 'customer', anonymized.id, 'update', anonymized);
      await enqueueOutbox(db, 'audit_log', audit.id, 'insert', audit);

      return anonymized;
    },
  );
}
