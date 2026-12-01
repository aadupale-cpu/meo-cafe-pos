import { buildDemoCafeSeedBundle, generateUlid, nowUtcIso } from '@meo/shared';
import type { MeoCafeDatabase } from './database.ts';

export interface SeedResult {
  seeded: boolean;
  storeName: string;
  counts: {
    users: number;
    tables: number;
    categories: number;
    items: number;
    cats: number;
    ingredients: number;
  };
}

/**
 * Seeds the local IndexedDB database with the white-label Demo Cat Cafe Template
 * if and only if no store exists yet. Safe to call on every app startup.
 */
export async function seedDatabaseIfEmpty(
  db: MeoCafeDatabase,
  pinIterations = 40_000,
): Promise<SeedResult> {
  const existingStore = await db.stores.toCollection().first();
  if (existingStore) {
    const [users, tables, categories, items, cats, ingredients] = await Promise.all([
      db.users.count(),
      db.dining_tables.count(),
      db.menu_categories.count(),
      db.menu_items.count(),
      db.cats.count(),
      db.ingredients.count(),
    ]);
    return {
      seeded: false,
      storeName: existingStore.name,
      counts: { users, tables, categories, items, cats, ingredients },
    };
  }

  const bundle = await buildDemoCafeSeedBundle(pinIterations);
  const now = nowUtcIso();

  await db.transaction(
    'rw',
    [
      db.stores,
      db.users,
      db.dining_tables,
      db.menu_categories,
      db.menu_items,
      db.modifier_groups,
      db.modifiers,
      db.menu_item_modifier_groups,
      db.cats,
      db.cat_floor_logs,
      db.cat_health_records,
      db.ingredients,
      db.recipe_lines,
      db.stock_movements,
      db.settings,
    ],
    async () => {
      await db.stores.add(bundle.store);
      await db.users.bulkAdd(bundle.users);
      await db.dining_tables.bulkAdd(bundle.tables);
      await db.menu_categories.bulkAdd(bundle.categories);
      await db.menu_items.bulkAdd(bundle.items);
      await db.modifier_groups.bulkAdd(bundle.modifierGroups);
      await db.modifiers.bulkAdd(bundle.modifiers);
      await db.menu_item_modifier_groups.bulkAdd(bundle.itemModifierGroups);
      await db.cats.bulkAdd(bundle.cats);

      // Start open floor logs for cats initially on_floor
      const initialLogs = bundle.cats
        .filter((c) => c.status === 'on_floor')
        .map((c) => ({
          id: generateUlid(),
          cat_id: c.id,
          session_id: null,
          on_floor_at: now,
          off_floor_at: null,
          reason: 'initial_demo_shift',
        }));
      if (initialLogs.length > 0) {
        await db.cat_floor_logs.bulkAdd(initialLogs);
      }

      await db.cat_health_records.bulkAdd(bundle.healthRecords);
      await db.ingredients.bulkAdd(bundle.ingredients);
      await db.recipe_lines.bulkAdd(bundle.recipeLines);

      // Seed opening inventory stock via append-only purchase movements
      const openingStock = bundle.ingredients.map((ing) => ({
        id: generateUlid(),
        ingredient_id: ing.id,
        qty_delta: Math.round(ing.reorder_level * 2.5),
        unit_cost_vnd: ing.cost_per_unit_vnd,
        reason: 'purchase' as const,
        ref_id: null,
        created_at: now,
      }));
      if (openingStock.length > 0) {
        await db.stock_movements.bulkAdd(openingStock);
      }

      await db.settings.bulkAdd(bundle.settings);
    },
  );

  return {
    seeded: true,
    storeName: bundle.store.name,
    counts: {
      users: bundle.users.length,
      tables: bundle.tables.length,
      categories: bundle.categories.length,
      items: bundle.items.length,
      cats: bundle.cats.length,
      ingredients: bundle.ingredients.length,
    },
  };
}

/**
 * Clears all local tables and re-seeds the Demo Cat Cafe Template.
 */
export async function resetToDemoTemplate(
  db: MeoCafeDatabase,
  pinIterations = 40_000,
): Promise<SeedResult> {
  await db.transaction('rw', db.tables.map((t) => t), async () => {
    for (const table of db.tables) {
      await table.clear();
    }
  });
  return seedDatabaseIfEmpty(db, pinIterations);
}
