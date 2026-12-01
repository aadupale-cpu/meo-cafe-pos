import {
  MenuItemSchema,
  SettingSchema,
  StoreSchema,
  nowUtcIso,
  type MenuCategory,
  type MenuItem,
  type Setting,
  type Store,
} from '@meo/shared';
import type { MeoCafeDatabase } from '../database.ts';
import { enqueueOutbox } from './outbox.ts';

export async function getPrimaryStore(db: MeoCafeDatabase): Promise<Store | null> {
  const first = await db.stores.toCollection().first();
  return first ?? null;
}

export async function upsertStore(db: MeoCafeDatabase, store: Store): Promise<Store> {
  const parsed = StoreSchema.parse({ ...store, updated_at: nowUtcIso() });
  await db.transaction('rw', [db.stores, db.sync_outbox], async () => {
    const exists = Boolean(await db.stores.get(parsed.id));
    await db.stores.put(parsed);
    await enqueueOutbox(db, 'store', parsed.id, exists ? 'update' : 'insert', parsed);
  });
  return parsed;
}

export async function listActiveCatalog(
  db: MeoCafeDatabase,
  storeId: string,
): Promise<{ categories: MenuCategory[]; items: MenuItem[] }> {
  const [cats, items] = await Promise.all([
    db.menu_categories.where('store_id').equals(storeId).sortBy('sort_order'),
    db.menu_items.where('store_id').equals(storeId).sortBy('sort_order'),
  ]);
  return {
    categories: cats.filter((c) => c.active),
    items: items.filter((i) => i.active),
  };
}

export async function upsertMenuItem(db: MeoCafeDatabase, item: MenuItem): Promise<MenuItem> {
  const parsed = MenuItemSchema.parse({ ...item, updated_at: nowUtcIso() });
  await db.transaction('rw', [db.menu_items, db.sync_outbox], async () => {
    const exists = Boolean(await db.menu_items.get(parsed.id));
    await db.menu_items.put(parsed);
    await enqueueOutbox(db, 'menu_item', parsed.id, exists ? 'update' : 'insert', parsed);
  });
  return parsed;
}

export async function upsertSetting(db: MeoCafeDatabase, setting: Setting): Promise<Setting> {
  const parsed = SettingSchema.parse({ ...setting, updated_at: nowUtcIso() });
  await db.transaction('rw', [db.settings, db.sync_outbox], async () => {
    const exists = Boolean(await db.settings.get(parsed.id));
    await db.settings.put(parsed);
    await enqueueOutbox(db, 'setting', parsed.id, exists ? 'update' : 'insert', parsed);
  });
  return parsed;
}
