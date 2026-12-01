import Dexie, { type EntityTable, type Table } from 'dexie';
import type {
  AuditLog,
  BankEvent,
  CashMovement,
  Cat,
  CatFloorLog,
  CatHealthRecord,
  CatShift,
  CompanionSession,
  CompanionSessionCat,
  Customer,
  DiningTable,
  FavoriteCat,
  Ingredient,
  LoyaltyLedger,
  MenuCategory,
  MenuItem,
  MenuItemModifierGroup,
  Modifier,
  ModifierGroup,
  Order,
  OrderLine,
  OrderLineModifier,
  Payment,
  RecipeLine,
  Setting,
  Shift,
  StockMovement,
  Store,
  SyncOutbox,
  User,
} from '@meo/shared';

export interface AuthLockout {
  user_id: string;
  failed_attempts: number;
  locked_until: string | null;
  updated_at: string;
}

export class MeoCafeDatabase extends Dexie {
  stores!: EntityTable<Store, 'id'>;
  users!: EntityTable<User, 'id'>;
  shifts!: EntityTable<Shift, 'id'>;
  cash_movements!: EntityTable<CashMovement, 'id'>;
  audit_logs!: EntityTable<AuditLog, 'id'>;
  settings!: EntityTable<Setting, 'id'>;

  menu_categories!: EntityTable<MenuCategory, 'id'>;
  menu_items!: EntityTable<MenuItem, 'id'>;
  modifier_groups!: EntityTable<ModifierGroup, 'id'>;
  modifiers!: EntityTable<Modifier, 'id'>;
  menu_item_modifier_groups!: Table<MenuItemModifierGroup, [string, string]>;

  dining_tables!: EntityTable<DiningTable, 'id'>;
  orders!: EntityTable<Order, 'id'>;
  order_lines!: EntityTable<OrderLine, 'id'>;
  order_line_modifiers!: EntityTable<OrderLineModifier, 'id'>;
  payments!: EntityTable<Payment, 'id'>;
  bank_events!: EntityTable<BankEvent, 'id'>;

  ingredients!: EntityTable<Ingredient, 'id'>;
  recipe_lines!: EntityTable<RecipeLine, 'id'>;
  stock_movements!: EntityTable<StockMovement, 'id'>;

  cats!: EntityTable<Cat, 'id'>;
  cat_shifts!: EntityTable<CatShift, 'id'>;
  cat_floor_logs!: EntityTable<CatFloorLog, 'id'>;
  cat_health_records!: EntityTable<CatHealthRecord, 'id'>;
  companion_sessions!: EntityTable<CompanionSession, 'id'>;
  companion_session_cats!: EntityTable<CompanionSessionCat, 'id'>;

  customers!: EntityTable<Customer, 'id'>;
  loyalty_ledger!: EntityTable<LoyaltyLedger, 'id'>;
  favorite_cats!: Table<FavoriteCat, [string, string]>;
  sync_outbox!: EntityTable<SyncOutbox, 'id'>;
  auth_lockouts!: EntityTable<AuthLockout, 'user_id'>;

  constructor(name = 'meo_cafe_pos_v1') {
    super(name);
    this.version(1).stores({
      stores: 'id',
      users: 'id, store_id, role, active',
      shifts: 'id, store_id, user_id, clock_in, clock_out',
      cash_movements: 'id, shift_id, created_at',
      audit_logs: 'id, store_id, user_id, entity, entity_id, created_at',
      settings: 'id, &[store_id+key], store_id',

      menu_categories: 'id, store_id, sort_order, active',
      menu_items: 'id, store_id, category_id, kind, sort_order, active',
      modifier_groups: 'id, store_id',
      modifiers: 'id, group_id, sort_order',
      menu_item_modifier_groups: '[item_id+group_id], item_id, group_id',

      dining_tables: 'id, store_id, active',
      orders: 'id, store_id, table_id, shift_id, status, [status+opened_at], opened_at',
      order_lines: 'id, order_id, item_id, status',
      order_line_modifiers: 'id, order_line_id',
      payments: 'id, order_id, shift_id, status, memo_code',
      bank_events: 'id, &[provider+provider_txn_id], matched_payment_id, match_status',

      ingredients: 'id, store_id',
      recipe_lines: 'id, item_id, ingredient_id',
      stock_movements: 'id, ingredient_id, [ingredient_id+created_at], created_at',

      cats: 'id, store_id, status, tier, active',
      cat_shifts: 'id, cat_id, date',
      cat_floor_logs: 'id, cat_id, [cat_id+on_floor_at], session_id',
      cat_health_records: 'id, cat_id, due_on',
      companion_sessions: 'id, order_line_id, table_id, cat_id, [cat_id+started_at], status',
      companion_session_cats: 'id, session_id, cat_id',

      customers: 'id, store_id, contact',
      loyalty_ledger: 'id, customer_id, order_id, created_at',
      favorite_cats: '[customer_id+cat_id], customer_id, cat_id',
      sync_outbox: 'id, entity, entity_id, synced_at, created_at',
      auth_lockouts: 'user_id',
    });
  }
}

export function createDatabase(name = 'meo_cafe_pos_v1'): MeoCafeDatabase {
  return new MeoCafeDatabase(name);
}

export const db = createDatabase();
