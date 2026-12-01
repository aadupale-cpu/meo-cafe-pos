import { z } from 'zod';

// ---- Primitives ----

export const UlidSchema = z.string().min(10).max(32);
export const IsoUtcSchema = z.string().datetime({ offset: true });
export const VndNonNegSchema = z.number().int().nonnegative();
export const VndSignedSchema = z.number().int();

// ---- Store & Staff ----

export const UserRoleSchema = z.enum(['staff', 'manager', 'owner']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const WebhookProviderSchema = z.enum(['demo', 'sepay', 'casso', 'custom']);
export type WebhookProvider = z.infer<typeof WebhookProviderSchema>;

export const StoreSchema = z.object({
  id: UlidSchema,
  name: z.string().min(1),
  tagline_vi: z.string().default(''),
  tagline_en: z.string().default(''),
  logo_uri: z.string().nullable().default(null),
  tax_code: z.string().nullable().default(null),
  timezone: z.string().default('Asia/Ho_Chi_Minh'),
  bank_bin: z.string().default(''),
  bank_account_no: z.string().default(''),
  bank_account_name: z.string().default(''),
  webhook_provider: WebhookProviderSchema.default('demo'),
  webhook_setup_complete: z.boolean().default(false),
  is_demo: z.boolean().default(true),
  created_at: IsoUtcSchema,
  updated_at: IsoUtcSchema,
});
export type Store = z.infer<typeof StoreSchema>;

export const UserSchema = z.object({
  id: UlidSchema,
  store_id: UlidSchema,
  display_name: z.string().min(1),
  role: UserRoleSchema,
  pin_hash: z.string().min(1),
  avatar_uri: z.string().nullable().default(null),
  active: z.boolean().default(true),
  created_at: IsoUtcSchema,
  updated_at: IsoUtcSchema,
});
export type User = z.infer<typeof UserSchema>;

export const ShiftSchema = z.object({
  id: UlidSchema,
  store_id: UlidSchema,
  user_id: UlidSchema,
  clock_in: IsoUtcSchema,
  clock_out: IsoUtcSchema.nullable().default(null),
  opening_cash_vnd: VndNonNegSchema,
  closing_cash_vnd: VndNonNegSchema.nullable().default(null),
  expected_cash_vnd: VndNonNegSchema.nullable().default(null),
  notes: z.string().default(''),
  updated_at: IsoUtcSchema,
});
export type Shift = z.infer<typeof ShiftSchema>;

export const CashMovementSchema = z.object({
  id: UlidSchema,
  shift_id: UlidSchema,
  user_id: UlidSchema,
  kind: z.enum(['cash_in', 'cash_out']),
  amount_vnd: VndNonNegSchema,
  reason: z.string().min(1),
  created_at: IsoUtcSchema,
});
export type CashMovement = z.infer<typeof CashMovementSchema>;

export const AuditLogSchema = z.object({
  id: UlidSchema,
  store_id: UlidSchema,
  user_id: UlidSchema,
  action: z.string().min(1),
  entity: z.string().min(1),
  entity_id: UlidSchema,
  before_json: z.string().nullable().default(null),
  after_json: z.string().nullable().default(null),
  reason: z.string().nullable().default(null),
  created_at: IsoUtcSchema,
});
export type AuditLog = z.infer<typeof AuditLogSchema>;

export const SettingSchema = z.object({
  id: UlidSchema,
  store_id: UlidSchema,
  key: z.string().min(1),
  value_json: z.string(),
  updated_at: IsoUtcSchema,
});
export type Setting = z.infer<typeof SettingSchema>;

// ---- Menu ----

export const MenuItemKindSchema = z.enum(['drink', 'food', 'pastry', 'treat', 'session']);
export type MenuItemKind = z.infer<typeof MenuItemKindSchema>;

export const MenuCategorySchema = z.object({
  id: UlidSchema,
  store_id: UlidSchema,
  name_vi: z.string().min(1),
  name_en: z.string().min(1),
  accent_token: z.enum(['matcha', 'espresso', 'peach', 'lavender', 'rose']).default('matcha'),
  sort_order: z.number().int().nonnegative(),
  active: z.boolean().default(true),
  updated_at: IsoUtcSchema,
});
export type MenuCategory = z.infer<typeof MenuCategorySchema>;

export const MenuItemSchema = z
  .object({
    id: UlidSchema,
    store_id: UlidSchema,
    category_id: UlidSchema,
    name_vi: z.string().min(1),
    name_en: z.string().min(1),
    description_vi: z.string().default(''),
    description_en: z.string().default(''),
    photo_uri: z.string().nullable().default(null),
    price_vnd: VndNonNegSchema,
    kind: MenuItemKindSchema,
    duration_min: z.number().int().positive().nullable().default(null),
    includes_drink: z.boolean().default(false),
    sort_order: z.number().int().nonnegative(),
    active: z.boolean().default(true),
    updated_at: IsoUtcSchema,
  })
  .refine((item) => item.kind !== 'session' || item.duration_min !== null, {
    message: 'duration_min is required when kind is session',
    path: ['duration_min'],
  });
export type MenuItem = z.infer<typeof MenuItemSchema>;

export const ModifierGroupSchema = z.object({
  id: UlidSchema,
  store_id: UlidSchema,
  name_vi: z.string().min(1),
  name_en: z.string().min(1),
  min_select: z.number().int().nonnegative(),
  max_select: z.number().int().positive(),
  updated_at: IsoUtcSchema,
});
export type ModifierGroup = z.infer<typeof ModifierGroupSchema>;

export const ModifierSchema = z.object({
  id: UlidSchema,
  group_id: UlidSchema,
  name_vi: z.string().min(1),
  name_en: z.string().min(1),
  price_delta_vnd: VndSignedSchema,
  sort_order: z.number().int().nonnegative(),
  updated_at: IsoUtcSchema,
});
export type Modifier = z.infer<typeof ModifierSchema>;

export const MenuItemModifierGroupSchema = z.object({
  item_id: UlidSchema,
  group_id: UlidSchema,
});
export type MenuItemModifierGroup = z.infer<typeof MenuItemModifierGroupSchema>;

// ---- Sales & Payments ----

export const TableSchema = z.object({
  id: UlidSchema,
  store_id: UlidSchema,
  label: z.string().min(1),
  zone: z.string().default('main'),
  active: z.boolean().default(true),
  updated_at: IsoUtcSchema,
});
export type DiningTable = z.infer<typeof TableSchema>;

export const OrderStatusSchema = z.enum(['open', 'paid', 'void']);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const OrderSchema = z.object({
  id: UlidSchema,
  store_id: UlidSchema,
  table_id: UlidSchema.nullable().default(null),
  shift_id: UlidSchema.nullable().default(null),
  customer_id: UlidSchema.nullable().default(null),
  opened_by: UlidSchema,
  status: OrderStatusSchema,
  opened_at: IsoUtcSchema,
  closed_at: IsoUtcSchema.nullable().default(null),
  subtotal_vnd: VndNonNegSchema,
  discount_vnd: VndNonNegSchema.default(0),
  discount_type: z.enum(['none', 'fixed', 'percent']).default('none'),
  discount_reason: z.string().nullable().default(null),
  total_vnd: VndNonNegSchema,
  void_reason: z.string().nullable().default(null),
  updated_at: IsoUtcSchema,
});
export type Order = z.infer<typeof OrderSchema>;

export const OrderLineSchema = z.object({
  id: UlidSchema,
  order_id: UlidSchema,
  item_id: UlidSchema,
  name_snapshot: z.string().min(1),
  unit_price_snapshot_vnd: VndNonNegSchema,
  qty: z.number().int().positive(),
  note: z.string().default(''),
  status: z.enum(['active', 'void']).default('active'),
  created_at: IsoUtcSchema,
});
export type OrderLine = z.infer<typeof OrderLineSchema>;

export const OrderLineModifierSchema = z.object({
  id: UlidSchema,
  order_line_id: UlidSchema,
  name_snapshot: z.string().min(1),
  price_delta_snapshot_vnd: VndSignedSchema,
});
export type OrderLineModifier = z.infer<typeof OrderLineModifierSchema>;

export const PaymentMethodSchema = z.enum(['cash', 'qr_transfer']);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

export const PaymentStatusSchema = z.enum(['pending', 'confirmed', 'needs_review', 'failed', 'void']);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const PaymentSchema = z.object({
  id: UlidSchema,
  order_id: UlidSchema,
  shift_id: UlidSchema.nullable().default(null),
  method: PaymentMethodSchema,
  amount_vnd: VndNonNegSchema,
  tendered_vnd: VndNonNegSchema.nullable().default(null),
  change_vnd: VndNonNegSchema.nullable().default(null),
  status: PaymentStatusSchema,
  memo_code: z.string().nullable().default(null),
  confirm_source: z.enum(['auto', 'manual']).nullable().default(null),
  confirmed_by: UlidSchema.nullable().default(null),
  confirmed_at: IsoUtcSchema.nullable().default(null),
  manual_reason: z.string().nullable().default(null),
  proof_photo_uri: z.string().nullable().default(null),
  created_at: IsoUtcSchema,
});
export type Payment = z.infer<typeof PaymentSchema>;

export const BankEventSchema = z.object({
  id: UlidSchema,
  provider: z.string().min(1),
  provider_txn_id: z.string().min(1),
  amount_vnd: VndNonNegSchema,
  memo_raw: z.string(),
  received_at: IsoUtcSchema,
  payload_json: z.string(),
  matched_payment_id: UlidSchema.nullable().default(null),
  match_status: z.enum(['matched', 'unmatched', 'amount_mismatch']),
});
export type BankEvent = z.infer<typeof BankEventSchema>;

// ---- Stock & Recipes ----

export const IngredientUnitSchema = z.enum(['g', 'ml', 'pcs']);
export type IngredientUnit = z.infer<typeof IngredientUnitSchema>;

export const IngredientSchema = z.object({
  id: UlidSchema,
  store_id: UlidSchema,
  name: z.string().min(1),
  unit: IngredientUnitSchema,
  cost_per_unit_vnd: z.number().nonnegative(),
  reorder_level: z.number().nonnegative(),
  updated_at: IsoUtcSchema,
});
export type Ingredient = z.infer<typeof IngredientSchema>;

export const RecipeLineSchema = z.object({
  id: UlidSchema,
  item_id: UlidSchema,
  ingredient_id: UlidSchema,
  qty: z.number().positive(),
  updated_at: IsoUtcSchema,
});
export type RecipeLine = z.infer<typeof RecipeLineSchema>;

export const StockMovementSchema = z.object({
  id: UlidSchema,
  ingredient_id: UlidSchema,
  qty_delta: z.number(),
  unit_cost_vnd: z.number().nonnegative().nullable().default(null),
  reason: z.enum(['purchase', 'sale', 'waste', 'count_adjust']),
  ref_id: UlidSchema.nullable().default(null),
  created_at: IsoUtcSchema,
});
export type StockMovement = z.infer<typeof StockMovementSchema>;

// ---- Cats, Tiers, Welfare & Companion Sessions ----

export const CatTierSchema = z.enum(['kitten', 'standard', 'vip']);
export type CatTier = z.infer<typeof CatTierSchema>;

export const CatStatusSchema = z.enum(['on_floor', 'resting', 'off']);
export type CatStatus = z.infer<typeof CatStatusSchema>;

export const CatSchema = z.object({
  id: UlidSchema,
  store_id: UlidSchema,
  name: z.string().min(1),
  breed: z.string().default(''),
  tier: CatTierSchema.default('standard'),
  status: CatStatusSchema.default('on_floor'),
  status_changed_at: IsoUtcSchema,
  rest_until: IsoUtcSchema.nullable().default(null),
  photo_uri: z.string().nullable().default(null),
  tags: z.array(z.string()).default([]),
  bio_vi: z.string().default(''),
  bio_en: z.string().default(''),
  favorite_treat: z.string().default(''),
  daily_treat_limit: z.number().int().nonnegative().default(4),
  notes: z.string().default(''),
  active: z.boolean().default(true),
  created_at: IsoUtcSchema,
  updated_at: IsoUtcSchema,
});
export type Cat = z.infer<typeof CatSchema>;

export const CatShiftSchema = z.object({
  id: UlidSchema,
  cat_id: UlidSchema,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  start_time: z.string().regex(/^\d{2}:\d{2}$/),
  end_time: z.string().regex(/^\d{2}:\d{2}$/),
  updated_at: IsoUtcSchema,
});
export type CatShift = z.infer<typeof CatShiftSchema>;

export const CatFloorLogSchema = z.object({
  id: UlidSchema,
  cat_id: UlidSchema,
  session_id: UlidSchema.nullable().default(null),
  on_floor_at: IsoUtcSchema,
  off_floor_at: IsoUtcSchema.nullable().default(null),
  reason: z.string().default(''),
});
export type CatFloorLog = z.infer<typeof CatFloorLogSchema>;

export const CatHealthRecordSchema = z.object({
  id: UlidSchema,
  cat_id: UlidSchema,
  type: z.enum(['vaccine', 'vet', 'note']),
  recorded_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  due_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  note: z.string().default(''),
  created_at: IsoUtcSchema,
});
export type CatHealthRecord = z.infer<typeof CatHealthRecordSchema>;

export const OvertimeRuleSchema = z.object({
  mode: z.enum(['per_block', 'flat']),
  block_min: z.number().int().positive().default(15),
  fee_vnd: VndNonNegSchema,
});
export type OvertimeRule = z.infer<typeof OvertimeRuleSchema>;

export const CompanionSessionSchema = z.object({
  id: UlidSchema,
  order_line_id: UlidSchema,
  table_id: UlidSchema.nullable().default(null),
  cat_id: UlidSchema.nullable().default(null),
  status: z.enum(['active', 'paused', 'ended']).default('active'),
  duration_min: z.number().int().positive(),
  started_at: IsoUtcSchema,
  paused_at: IsoUtcSchema.nullable().default(null),
  ended_at: IsoUtcSchema.nullable().default(null),
  paused_total_sec: z.number().int().nonnegative().default(0),
  was_gacha: z.boolean().default(false),
  treats_used: z.number().int().nonnegative().default(0),
  overtime_rule_json: z.string(),
  updated_at: IsoUtcSchema,
});
export type CompanionSession = z.infer<typeof CompanionSessionSchema>;

export const CompanionSessionCatSchema = z.object({
  id: UlidSchema,
  session_id: UlidSchema,
  cat_id: UlidSchema,
  assigned_at: IsoUtcSchema,
  unassigned_at: IsoUtcSchema.nullable().default(null),
  reason: z.string().default(''),
});
export type CompanionSessionCat = z.infer<typeof CompanionSessionCatSchema>;

// ---- Loyalty & Sync ----

export const CustomerSchema = z.object({
  id: UlidSchema,
  store_id: UlidSchema,
  display_name: z.string().min(1),
  contact: z.string().nullable().default(null),
  consent_at: IsoUtcSchema.nullable().default(null),
  anonymized_at: IsoUtcSchema.nullable().default(null),
  created_at: IsoUtcSchema,
  updated_at: IsoUtcSchema,
});
export type Customer = z.infer<typeof CustomerSchema>;

export const LoyaltyLedgerSchema = z.object({
  id: UlidSchema,
  customer_id: UlidSchema,
  points_delta: z.number().int().default(0),
  stamps_delta: z.number().int().default(0),
  reason: z.string().min(1),
  order_id: UlidSchema.nullable().default(null),
  created_at: IsoUtcSchema,
});
export type LoyaltyLedger = z.infer<typeof LoyaltyLedgerSchema>;

export const FavoriteCatSchema = z.object({
  customer_id: UlidSchema,
  cat_id: UlidSchema,
});
export type FavoriteCat = z.infer<typeof FavoriteCatSchema>;

export const SyncOutboxSchema = z.object({
  id: UlidSchema,
  entity: z.string().min(1),
  entity_id: UlidSchema,
  op: z.enum(['insert', 'update', 'void']),
  payload_json: z.string(),
  created_at: IsoUtcSchema,
  synced_at: IsoUtcSchema.nullable().default(null),
});
export type SyncOutbox = z.infer<typeof SyncOutboxSchema>;

// ---- Typed Settings Payloads ----

export const WelfareSettingsSchema = z.object({
  max_floor_min_per_session: z.number().int().positive().default(60),
  min_rest_min: z.number().int().positive().default(30),
  max_floor_min_per_day: z.number().int().positive().default(240),
  warn_before_min: z.number().int().nonnegative().default(10),
  health_due_warning_days: z.number().int().nonnegative().default(14),
  max_treats_per_session: z.number().int().nonnegative().default(2),
});
export type WelfareSettings = z.infer<typeof WelfareSettingsSchema>;

export const CatTierMetaSchema = z.object({
  tier: CatTierSchema,
  label_vi: z.string(),
  label_en: z.string(),
  surcharge_vnd: VndNonNegSchema,
});
export type CatTierMeta = z.infer<typeof CatTierMetaSchema>;

export const SecuritySettingsSchema = z.object({
  idle_signout_min: z.number().int().positive().default(15),
  max_pin_attempts: z.number().int().positive().default(5),
  lockout_sec: z.number().int().positive().default(60),
});
export type SecuritySettings = z.infer<typeof SecuritySettingsSchema>;
