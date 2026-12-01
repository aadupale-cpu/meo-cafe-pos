import { DEFAULT_TIMEZONE, type Cat, type MenuItem } from '@meo/shared';
import type { MeoCafeDatabase } from '../database.ts';
import {
  listIngredientStockSummaries,
  type IngredientStockSummary,
} from './stockRepo.ts';
import { getStoreDateKey } from './welfareRepo.ts';

export interface HourlySalesBucket {
  hour: number;
  salesVnd: number;
  orderCount: number;
}

export interface TopItemStat {
  itemId: string;
  name: string;
  qty: number;
  revenueVnd: number;
}

export interface CatSessionStat {
  cat: Cat;
  sessionCount: number;
}

export interface ItemMarginStat {
  item: MenuItem;
  priceVnd: number;
  ingredientCostVnd: number;
  marginVnd: number;
  marginPct: number;
}

export interface OwnerDashboardReport {
  scope: 'today' | 'all';
  totalSalesVnd: number;
  orderCount: number;
  avgTicketVnd: number;
  totalDiscountsVnd: number;
  cashCountedVnd: number;
  cashExpectedVnd: number;
  cashVarianceVnd: number;
  salesByHour: HourlySalesBucket[];
  topItems: TopItemStat[];
  sessionsPerCat: CatSessionStat[];
  itemMargins: ItemMarginStat[];
  lowStockItems: IngredientStockSummary[];
}

function getVietnamHour(isoUtc: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: DEFAULT_TIMEZONE,
    hour: '2-digit',
    hour12: false,
  }).formatToParts(new Date(isoUtc));
  const raw = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  return raw === 24 ? 0 : Math.max(0, Math.min(23, raw));
}

/**
 * Rebuilds the full Owner Dashboard (S4) strictly from ledgers, orders, recipes, and sessions.
 */
export async function buildOwnerDashboardReport(
  db: MeoCafeDatabase,
  storeId: string,
  scope: 'today' | 'all' = 'today',
  nowMs = Date.now(),
): Promise<OwnerDashboardReport> {
  const todayKey = getStoreDateKey(nowMs);

  const [
    orders,
    orderLines,
    shifts,
    cats,
    sessions,
    sessionCats,
    menuItems,
    ingredients,
    recipeLines,
    stockSummaries,
  ] = await Promise.all([
    db.orders.where('store_id').equals(storeId).toArray(),
    db.order_lines.toArray(),
    db.shifts.where('store_id').equals(storeId).toArray(),
    db.cats.where('store_id').equals(storeId).toArray(),
    db.companion_sessions.toArray(),
    db.companion_session_cats.toArray(),
    db.menu_items.where('store_id').equals(storeId).toArray(),
    db.ingredients.where('store_id').equals(storeId).toArray(),
    db.recipe_lines.toArray(),
    listIngredientStockSummaries(db, storeId),
  ]);

  const paidOrders = orders.filter((o) => {
    if (o.status !== 'paid') return false;
    if (scope === 'all') return true;
    const stamp = o.closed_at ?? o.opened_at;
    return getStoreDateKey(Date.parse(stamp)) === todayKey;
  });

  const paidOrderIds = new Set(paidOrders.map((o) => o.id));
  const totalSalesVnd = paidOrders.reduce((s, o) => s + o.total_vnd, 0);
  const orderCount = paidOrders.length;
  const avgTicketVnd = orderCount > 0 ? Math.round(totalSalesVnd / orderCount) : 0;
  const totalDiscountsVnd = paidOrders.reduce((s, o) => s + o.discount_vnd, 0);

  // Sales by hour (0..23 in Asia/Ho_Chi_Minh)
  const hourBuckets: HourlySalesBucket[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    salesVnd: 0,
    orderCount: 0,
  }));
  for (const order of paidOrders) {
    const hr = getVietnamHour(order.closed_at ?? order.opened_at);
    const bucket = hourBuckets[hr]!;
    bucket.salesVnd += order.total_vnd;
    bucket.orderCount += 1;
  }

  // Top selling items
  const itemAgg = new Map<string, TopItemStat>();
  for (const line of orderLines) {
    if (line.status === 'void' || !paidOrderIds.has(line.order_id)) continue;
    const existing = itemAgg.get(line.item_id);
    const rev = line.unit_price_snapshot_vnd * line.qty;
    if (existing) {
      existing.qty += line.qty;
      existing.revenueVnd += rev;
    } else {
      itemAgg.set(line.item_id, {
        itemId: line.item_id,
        name: line.name_snapshot,
        qty: line.qty,
        revenueVnd: rev,
      });
    }
  }
  const topItems = Array.from(itemAgg.values())
    .sort((a, b) => b.qty - a.qty || b.revenueVnd - a.revenueVnd)
    .slice(0, 8);

  // Cash counted vs expected from closed shifts in scope
  const relevantShifts = shifts.filter((s) => {
    if (s.clock_out === null) return false;
    if (scope === 'all') return true;
    return getStoreDateKey(Date.parse(s.clock_out)) === todayKey;
  });
  const cashCountedVnd = relevantShifts.reduce((sum, s) => sum + (s.closing_cash_vnd ?? 0), 0);
  const cashExpectedVnd = relevantShifts.reduce((sum, s) => sum + (s.expected_cash_vnd ?? 0), 0);
  const cashVarianceVnd = cashCountedVnd - cashExpectedVnd;

  // Sessions per cat (uses companion_session_cats so mid-session swaps are counted accurately)
  const relevantSessionIds = new Set(
    sessions
      .filter((s) =>
        scope === 'all' ? true : getStoreDateKey(Date.parse(s.started_at)) === todayKey,
      )
      .map((s) => s.id),
  );
  const sessionSetByCat = new Map<string, Set<string>>();
  for (const assignment of sessionCats) {
    if (!relevantSessionIds.has(assignment.session_id)) continue;
    const set = sessionSetByCat.get(assignment.cat_id) ?? new Set<string>();
    set.add(assignment.session_id);
    sessionSetByCat.set(assignment.cat_id, set);
  }
  for (const s of sessions) {
    if (!relevantSessionIds.has(s.id) || !s.cat_id) continue;
    const set = sessionSetByCat.get(s.cat_id) ?? new Set<string>();
    set.add(s.id);
    sessionSetByCat.set(s.cat_id, set);
  }
  const sessionsPerCat: CatSessionStat[] = cats
    .filter((c) => c.active)
    .map((cat) => ({
      cat,
      sessionCount: sessionSetByCat.get(cat.id)?.size ?? 0,
    }))
    .sort((a, b) => b.sessionCount - a.sessionCount || a.cat.name.localeCompare(b.cat.name));

  // Ingredient cost & margin per menu item with recipes
  const ingMap = new Map(ingredients.map((i) => [i.id, i]));
  const recipesByItem = new Map<string, typeof recipeLines>();
  for (const rl of recipeLines) {
    const arr = recipesByItem.get(rl.item_id) ?? [];
    arr.push(rl);
    recipesByItem.set(rl.item_id, arr);
  }

  const itemMargins: ItemMarginStat[] = [];
  for (const item of menuItems) {
    const rls = recipesByItem.get(item.id);
    if (!rls || rls.length === 0) continue;
    let exactCost = 0;
    for (const rl of rls) {
      const ing = ingMap.get(rl.ingredient_id);
      if (ing) {
        exactCost += rl.qty * ing.cost_per_unit_vnd;
      }
    }
    const ingredientCostVnd = Math.round(exactCost);
    const marginVnd = item.price_vnd - ingredientCostVnd;
    const marginPct = item.price_vnd > 0 ? Math.round((marginVnd / item.price_vnd) * 100) : 0;
    itemMargins.push({
      item,
      priceVnd: item.price_vnd,
      ingredientCostVnd,
      marginVnd,
      marginPct,
    });
  }
  itemMargins.sort((a, b) => b.marginPct - a.marginPct);

  const lowStockItems = stockSummaries.filter((s) => s.isLowStock);

  return {
    scope,
    totalSalesVnd,
    orderCount,
    avgTicketVnd,
    totalDiscountsVnd,
    cashCountedVnd,
    cashExpectedVnd,
    cashVarianceVnd,
    salesByHour: hourBuckets,
    topItems,
    sessionsPerCat,
    itemMargins,
    lowStockItems,
  };
}
