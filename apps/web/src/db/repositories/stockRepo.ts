import {
  IngredientSchema,
  RecipeLineSchema,
  StockMovementSchema,
  generateUlid,
  nowUtcIso,
  type Ingredient,
  type RecipeLine,
  type StockMovement,
} from '@meo/shared';
import type { MeoCafeDatabase } from '../database.ts';
import { enqueueOutbox } from './outbox.ts';

export interface IngredientStockSummary {
  ingredient: Ingredient;
  balance: number;
  isLowStock: boolean;
}

export async function listIngredientStockSummaries(
  db: MeoCafeDatabase,
  storeId: string,
): Promise<IngredientStockSummary[]> {
  const [ingredients, movements] = await Promise.all([
    db.ingredients.where('store_id').equals(storeId).toArray(),
    db.stock_movements.toArray(),
  ]);

  const balanceByIng = new Map<string, number>();
  for (const m of movements) {
    balanceByIng.set(m.ingredient_id, (balanceByIng.get(m.ingredient_id) ?? 0) + m.qty_delta);
  }

  return ingredients
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((ingredient) => {
      const balance = Math.round((balanceByIng.get(ingredient.id) ?? 0) * 100) / 100;
      return {
        ingredient,
        balance,
        isLowStock: balance <= ingredient.reorder_level,
      };
    });
}

export async function recordStockMovement(
  db: MeoCafeDatabase,
  input: {
    ingredientId: string;
    qtyDelta: number;
    reason: StockMovement['reason'];
    unitCostVnd?: number | null;
    refId?: string | null;
  },
): Promise<StockMovement> {
  const movement = StockMovementSchema.parse({
    id: generateUlid(),
    ingredient_id: input.ingredientId,
    qty_delta: input.qtyDelta,
    unit_cost_vnd: input.unitCostVnd ?? null,
    reason: input.reason,
    ref_id: input.refId ?? null,
    created_at: nowUtcIso(),
  });

  await db.transaction('rw', [db.stock_movements, db.sync_outbox], async () => {
    await db.stock_movements.add(movement);
    await enqueueOutbox(db, 'stock_movement', movement.id, 'insert', movement);
  });

  return movement;
}

/**
 * Automatically writes negative stock_movement (reason=sale) rows for a paid order
 * based on linked recipe_lines. Strictly idempotent per orderId.
 */
export async function deductStockForPaidOrder(
  db: MeoCafeDatabase,
  orderId: string,
): Promise<StockMovement[]> {
  const order = await db.orders.get(orderId);
  if (!order || order.status !== 'paid') return [];

  // Idempotency guard
  const existingMovements = await db.stock_movements.toArray();
  const alreadyDeducted = existingMovements.some(
    (m) => m.reason === 'sale' && m.ref_id === orderId,
  );
  if (alreadyDeducted) return [];

  const [lines, allRecipes] = await Promise.all([
    db.order_lines.where('order_id').equals(orderId).toArray(),
    db.recipe_lines.toArray(),
  ]);

  const recipesByItem = new Map<string, RecipeLine[]>();
  for (const r of allRecipes) {
    const arr = recipesByItem.get(r.item_id) ?? [];
    arr.push(r);
    recipesByItem.set(r.item_id, arr);
  }

  // Aggregate usage per ingredient across all active lines
  const deltaByIngredient = new Map<string, number>();
  for (const line of lines) {
    if (line.status === 'void') continue;
    const itemRecipes = recipesByItem.get(line.item_id) ?? [];
    for (const rec of itemRecipes) {
      const prev = deltaByIngredient.get(rec.ingredient_id) ?? 0;
      deltaByIngredient.set(rec.ingredient_id, prev - rec.qty * line.qty);
    }
  }

  if (deltaByIngredient.size === 0) return [];

  const now = nowUtcIso();
  const created: StockMovement[] = [];

  await db.transaction('rw', [db.stock_movements, db.sync_outbox], async () => {
    for (const [ingredientId, qtyDelta] of deltaByIngredient.entries()) {
      const mov = StockMovementSchema.parse({
        id: generateUlid(),
        ingredient_id: ingredientId,
        qty_delta: qtyDelta,
        unit_cost_vnd: null,
        reason: 'sale',
        ref_id: orderId,
        created_at: now,
      });
      await db.stock_movements.add(mov);
      await enqueueOutbox(db, 'stock_movement', mov.id, 'insert', mov);
      created.push(mov);
    }
  });

  return created;
}

export async function upsertIngredient(
  db: MeoCafeDatabase,
  ingredient: Ingredient,
): Promise<Ingredient> {
  const parsed = IngredientSchema.parse({ ...ingredient, updated_at: nowUtcIso() });
  await db.transaction('rw', [db.ingredients, db.sync_outbox], async () => {
    const exists = Boolean(await db.ingredients.get(parsed.id));
    await db.ingredients.put(parsed);
    await enqueueOutbox(db, 'ingredient', parsed.id, exists ? 'update' : 'insert', parsed);
  });
  return parsed;
}

export async function upsertRecipeLine(
  db: MeoCafeDatabase,
  input: { id?: string; item_id: string; ingredient_id: string; qty: number },
): Promise<RecipeLine> {
  const parsed = RecipeLineSchema.parse({
    id: input.id ?? generateUlid(),
    item_id: input.item_id,
    ingredient_id: input.ingredient_id,
    qty: input.qty,
    updated_at: nowUtcIso(),
  });
  await db.transaction('rw', [db.recipe_lines, db.sync_outbox], async () => {
    const exists = Boolean(await db.recipe_lines.get(parsed.id));
    await db.recipe_lines.put(parsed);
    await enqueueOutbox(db, 'recipe_line', parsed.id, exists ? 'update' : 'insert', parsed);
  });
  return parsed;
}
