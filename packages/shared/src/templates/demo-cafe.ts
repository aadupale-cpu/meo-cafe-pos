import type {
  Cat,
  CatHealthRecord,
  CatTierMeta,
  DiningTable,
  Ingredient,
  MenuCategory,
  MenuItem,
  MenuItemModifierGroup,
  Modifier,
  ModifierGroup,
  OvertimeRule,
  RecipeLine,
  SecuritySettings,
  Setting,
  Store,
  User,
  WelfareSettings,
} from '../schemas/entities.ts';
import { nowUtcIso } from '../utils/format.ts';
import { hashPin } from '../utils/pin.ts';
import { generateUlid } from '../utils/ulid.ts';

export interface DemoUserCredential {
  display_name: string;
  role: 'owner' | 'manager' | 'staff';
  demoPin: string;
}

export const DEMO_CREDENTIALS: readonly DemoUserCredential[] = [
  { display_name: 'Chủ quán (Owner)', role: 'owner', demoPin: '9999' },
  { display_name: 'Quản lý Linh', role: 'manager', demoPin: '5678' },
  { display_name: 'Nhân viên Minh', role: 'staff', demoPin: '1234' },
] as const;

export const DEFAULT_WELFARE_SETTINGS: WelfareSettings = {
  max_floor_min_per_session: 60,
  min_rest_min: 30,
  max_floor_min_per_day: 240,
  warn_before_min: 10,
  health_due_warning_days: 14,
  max_treats_per_session: 2,
};

export const DEFAULT_OVERTIME_RULE: OvertimeRule = {
  mode: 'per_block',
  block_min: 15,
  fee_vnd: 25_000,
};

export const DEFAULT_SECURITY_SETTINGS: SecuritySettings = {
  idle_signout_min: 15,
  max_pin_attempts: 5,
  lockout_sec: 60,
};

export const DEFAULT_CAT_TIERS: CatTierMeta[] = [
  { tier: 'kitten', label_vi: 'Mèo con', label_en: 'Kitten', surcharge_vnd: 15_000 },
  { tier: 'standard', label_vi: 'Bạn thân', label_en: 'Classic', surcharge_vnd: 0 },
  { tier: 'vip', label_vi: 'Sao quán', label_en: 'Star VIP', surcharge_vnd: 20_000 },
];

export interface DemoCafeSeedBundle {
  store: Store;
  users: User[];
  tables: DiningTable[];
  categories: MenuCategory[];
  items: MenuItem[];
  modifierGroups: ModifierGroup[];
  modifiers: Modifier[];
  itemModifierGroups: MenuItemModifierGroup[];
  cats: Cat[];
  healthRecords: CatHealthRecord[];
  ingredients: Ingredient[];
  recipeLines: RecipeLine[];
  settings: Setting[];
}

function addDaysIsoDate(daysFromNow: number): string {
  const d = new Date(Date.now() + daysFromNow * 86_400_000);
  return d.toISOString().slice(0, 10);
}

/**
 * Builds a complete, realistic white-label Cat Cafe Demo Seed Bundle.
 * Clients can start immediately with this template, then customize branding,
 * photos, menu items, pricing, cats, and live bank webhooks in Owner settings.
 */
export async function buildDemoCafeSeedBundle(pinIterations = 40_000): Promise<DemoCafeSeedBundle> {
  const now = nowUtcIso();
  const storeId = generateUlid();

  const store: Store = {
    id: storeId,
    name: 'Mèo Mây Café',
    tagline_vi: 'Cà phê thủ công & Không gian mèo thư giãn',
    tagline_en: 'Craft Coffee & Serene Cat Lounge',
    logo_uri: '/art/mascot-coffee-cat.jpg',
    tax_code: null,
    timezone: 'Asia/Ho_Chi_Minh',
    bank_bin: '970422', // MB Bank (demo placeholder)
    bank_account_no: '0000123456789',
    bank_account_name: 'MEO MAY CAFE DEMO',
    webhook_provider: 'demo',
    webhook_setup_complete: false,
    is_demo: true,
    created_at: now,
    updated_at: now,
  };

  const users: User[] = await Promise.all(
    DEMO_CREDENTIALS.map(async (cred) => ({
      id: generateUlid(),
      store_id: storeId,
      display_name: cred.display_name,
      role: cred.role,
      pin_hash: await hashPin(cred.demoPin, pinIterations),
      avatar_uri: null,
      active: true,
      created_at: now,
      updated_at: now,
    })),
  );

  const tables: DiningTable[] = [
    { id: generateUlid(), store_id: storeId, label: 'Bàn 1 · Cửa sổ', zone: 'window', active: true, updated_at: now },
    { id: generateUlid(), store_id: storeId, label: 'Bàn 2 · Cửa sổ', zone: 'window', active: true, updated_at: now },
    { id: generateUlid(), store_id: storeId, label: 'Bàn 3 · Góc Matcha', zone: 'lounge', active: true, updated_at: now },
    { id: generateUlid(), store_id: storeId, label: 'Bàn 4 · Thảm Mèo', zone: 'cat_floor', active: true, updated_at: now },
    { id: generateUlid(), store_id: storeId, label: 'Bàn 5 · Thảm Mèo', zone: 'cat_floor', active: true, updated_at: now },
    { id: generateUlid(), store_id: storeId, label: 'Bàn 6 · Góc Yên Tĩnh', zone: 'quiet', active: true, updated_at: now },
  ];

  // Categories
  const catCoffee: MenuCategory = {
    id: generateUlid(),
    store_id: storeId,
    name_vi: 'Cà phê',
    name_en: 'Coffee',
    accent_token: 'espresso',
    sort_order: 1,
    active: true,
    updated_at: now,
  };
  const catTea: MenuCategory = {
    id: generateUlid(),
    store_id: storeId,
    name_vi: 'Trà & Matcha',
    name_en: 'Tea & Matcha',
    accent_token: 'matcha',
    sort_order: 2,
    active: true,
    updated_at: now,
  };
  const catPastry: MenuCategory = {
    id: generateUlid(),
    store_id: storeId,
    name_vi: 'Bánh ngọt',
    name_en: 'Pastries & Desserts',
    accent_token: 'peach',
    sort_order: 3,
    active: true,
    updated_at: now,
  };
  const catFood: MenuCategory = {
    id: generateUlid(),
    store_id: storeId,
    name_vi: 'Món nhẹ',
    name_en: 'Cafe Food',
    accent_token: 'peach',
    sort_order: 4,
    active: true,
    updated_at: now,
  };
  const catSessions: MenuCategory = {
    id: generateUlid(),
    store_id: storeId,
    name_vi: 'Gói Mèo & Snack',
    name_en: 'Cat Sessions & Treats',
    accent_token: 'lavender',
    sort_order: 5,
    active: true,
    updated_at: now,
  };

  const categories = [catCoffee, catTea, catPastry, catFood, catSessions];

  // Modifier Groups
  const mgIce: ModifierGroup = {
    id: generateUlid(),
    store_id: storeId,
    name_vi: 'Mức đá',
    name_en: 'Ice Level',
    min_select: 0,
    max_select: 1,
    updated_at: now,
  };
  const mgSugar: ModifierGroup = {
    id: generateUlid(),
    store_id: storeId,
    name_vi: 'Độ ngọt',
    name_en: 'Sweetness',
    min_select: 0,
    max_select: 1,
    updated_at: now,
  };
  const mgUpgrade: ModifierGroup = {
    id: generateUlid(),
    store_id: storeId,
    name_vi: 'Tùy chọn thêm',
    name_en: 'Add-ons',
    min_select: 0,
    max_select: 2,
    updated_at: now,
  };
  const modifierGroups = [mgIce, mgSugar, mgUpgrade];

  const modifiers: Modifier[] = [
    { id: generateUlid(), group_id: mgIce.id, name_vi: 'Đá thường', name_en: 'Regular ice', price_delta_vnd: 0, sort_order: 1, updated_at: now },
    { id: generateUlid(), group_id: mgIce.id, name_vi: 'Ít đá', name_en: 'Less ice', price_delta_vnd: 0, sort_order: 2, updated_at: now },
    { id: generateUlid(), group_id: mgIce.id, name_vi: 'Nóng', name_en: 'Hot', price_delta_vnd: 0, sort_order: 3, updated_at: now },
    { id: generateUlid(), group_id: mgSugar.id, name_vi: '100% đường', name_en: '100% sweet', price_delta_vnd: 0, sort_order: 1, updated_at: now },
    { id: generateUlid(), group_id: mgSugar.id, name_vi: '50% đường', name_en: '50% sweet', price_delta_vnd: 0, sort_order: 2, updated_at: now },
    { id: generateUlid(), group_id: mgSugar.id, name_vi: 'Không đường', name_en: 'No sugar', price_delta_vnd: 0, sort_order: 3, updated_at: now },
    { id: generateUlid(), group_id: mgUpgrade.id, name_vi: 'Size Lớn (+L)', name_en: 'Large Size (+L)', price_delta_vnd: 10_000, sort_order: 1, updated_at: now },
    { id: generateUlid(), group_id: mgUpgrade.id, name_vi: 'Đổi sữa yến mạch', name_en: 'Oat milk swap', price_delta_vnd: 12_000, sort_order: 2, updated_at: now },
    { id: generateUlid(), group_id: mgUpgrade.id, name_vi: 'Thêm 1 shot Espresso', name_en: 'Extra Espresso shot', price_delta_vnd: 12_000, sort_order: 3, updated_at: now },
  ];

  // Menu Items (18 realistic cat cafe items across all 5 categories)
  const items: MenuItem[] = [
    // Coffee
    {
      id: generateUlid(),
      store_id: storeId,
      category_id: catCoffee.id,
      name_vi: 'Cà phê sữa đá',
      name_en: 'Vietnamese Iced Milk Coffee',
      description_vi: 'Robusta rang mộc pha phin đậm đà hòa quyện sữa đặc béo mịn.',
      description_en: 'Bold traditional phin-brewed Robusta balanced with creamy condensed milk.',
      photo_uri: null,
      price_vnd: 35_000,
      kind: 'drink',
      duration_min: null,
      includes_drink: false,
      sort_order: 1,
      active: true,
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      category_id: catCoffee.id,
      name_vi: 'Bạc xỉu kem muối',
      name_en: 'Salted Cream White Coffee',
      description_vi: 'Sữa tươi thanh nhẹ, chút cà phê thơm cùng lớp kem muối mịn.',
      description_en: 'Silky milk kissed with Vietnamese espresso and airy sea-salt cream.',
      photo_uri: null,
      price_vnd: 42_000,
      kind: 'drink',
      duration_min: null,
      includes_drink: false,
      sort_order: 2,
      active: true,
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      category_id: catCoffee.id,
      name_vi: 'Cold Brew Cam Vàng',
      name_en: 'Citrus Cold Brew',
      description_vi: 'Ủ lạnh 16 giờ từ Arabica Cầu Đất kèm lát cam vàng tươi mát.',
      description_en: '16-hour Cầu Đất Arabica cold brew infused with bright navel orange.',
      photo_uri: null,
      price_vnd: 48_000,
      kind: 'drink',
      duration_min: null,
      includes_drink: false,
      sort_order: 3,
      active: true,
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      category_id: catCoffee.id,
      name_vi: 'Cà phê đen đá',
      name_en: 'Iced Black Coffee',
      description_vi: 'Hương vị nguyên bản đậm đà, hậu vị sô-cô-la nhẹ.',
      description_en: 'Clean, full-bodied Vietnamese black coffee with subtle cocoa notes.',
      photo_uri: null,
      price_vnd: 30_000,
      kind: 'drink',
      duration_min: null,
      includes_drink: false,
      sort_order: 4,
      active: true,
      updated_at: now,
    },

    // Tea & Matcha
    {
      id: generateUlid(),
      store_id: storeId,
      category_id: catTea.id,
      name_vi: 'Kyoto Matcha Latte',
      name_en: 'Kyoto Ceremonial Matcha Latte',
      description_vi: 'Bột Uji Matcha đánh tay mịn bọt kết hợp sữa tươi thanh dịu.',
      description_en: 'Hand-whisked ceremonial Uji matcha layered over velvety fresh milk.',
      photo_uri: null,
      price_vnd: 55_000,
      kind: 'drink',
      duration_min: null,
      includes_drink: false,
      sort_order: 1,
      active: true,
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      category_id: catTea.id,
      name_vi: 'Trà đào cam sả',
      name_en: 'Peach Lemongrass Tea',
      description_vi: 'Trà đen ủ thơm, đào miếng giòn ngọt và hương sả dịu nhẹ.',
      description_en: 'Fragrant black tea steeped with crisp peach slices, orange, and lemongrass.',
      photo_uri: null,
      price_vnd: 45_000,
      kind: 'drink',
      duration_min: null,
      includes_drink: false,
      sort_order: 2,
      active: true,
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      category_id: catTea.id,
      name_vi: 'Trà vải hoa hồng',
      name_en: 'Rose Lychee Iced Tea',
      description_vi: 'Trà ô long hương hoa hồng tự nhiên cùng trái vải mọng nước.',
      description_en: 'Floral rose oolong tea paired with sweet whole lychees.',
      photo_uri: null,
      price_vnd: 45_000,
      kind: 'drink',
      duration_min: null,
      includes_drink: false,
      sort_order: 3,
      active: true,
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      category_id: catTea.id,
      name_vi: 'Hojicha Kem Sữa',
      name_en: 'Roasted Hojicha Latte',
      description_vi: 'Trà xanh rang Nhật Bản ít caffeine, thơm hương hạt dẻ ấm áp.',
      description_en: 'Low-caffeine roasted Japanese green tea with toasted nutty warmth.',
      photo_uri: null,
      price_vnd: 52_000,
      kind: 'drink',
      duration_min: null,
      includes_drink: false,
      sort_order: 4,
      active: true,
      updated_at: now,
    },

    // Pastries & Desserts
    {
      id: generateUlid(),
      store_id: storeId,
      category_id: catPastry.id,
      name_vi: 'Bánh quy Chân Mèo Bơ Pháp',
      name_en: 'French Butter Cat-Paw Cookie',
      description_vi: 'Bánh quy bơ thơm giòn tạo hình đệm chân mèo đáng yêu.',
      description_en: 'Crisp French-butter shortbread baked in an adorable cat-paw silhouette.',
      photo_uri: null,
      price_vnd: 32_000,
      kind: 'pastry',
      duration_min: null,
      includes_drink: false,
      sort_order: 1,
      active: true,
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      category_id: catPastry.id,
      name_vi: 'Basque Burnt Cheesecake',
      name_en: 'Basque Burnt Cheesecake',
      description_vi: 'Lớp mặt caramel xém nhẹ, nhân phô mai béo mềm tan trong miệng.',
      description_en: 'Caramelized top with an irresistibly creamy, custard-soft cream cheese center.',
      photo_uri: null,
      price_vnd: 58_000,
      kind: 'pastry',
      duration_min: null,
      includes_drink: false,
      sort_order: 2,
      active: true,
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      category_id: catPastry.id,
      name_vi: 'Tiramisu Matcha',
      name_en: 'Matcha Tiramisu',
      description_vi: 'Mascarpone nhẹ tênh cùng bánh sampa thấm trà xanh Uji.',
      description_en: 'Featherlight mascarpone layered with Uji matcha-soaked ladyfingers.',
      photo_uri: null,
      price_vnd: 55_000,
      kind: 'pastry',
      duration_min: null,
      includes_drink: false,
      sort_order: 3,
      active: true,
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      category_id: catPastry.id,
      name_vi: 'Croissant Bơ Tươi',
      name_en: 'Warm Butter Croissant',
      description_vi: 'Nướng giòn mỗi sáng, ngàn lớp thơm bơ Pháp tự nhiên.',
      description_en: 'Flaky, golden pastry baked fresh each morning with cultured butter.',
      photo_uri: null,
      price_vnd: 38_000,
      kind: 'pastry',
      duration_min: null,
      includes_drink: false,
      sort_order: 4,
      active: true,
      updated_at: now,
    },

    // Cafe Food
    {
      id: generateUlid(),
      store_id: storeId,
      category_id: catFood.id,
      name_vi: 'Sandwich Trứng Gà Nhật (Tamago)',
      name_en: 'Japanese Tamago Egg Sando',
      description_vi: 'Bánh mì sữa mềm kẹp trứng gà béo mịn chuẩn kiểu Kyoto.',
      description_en: 'Pillow-soft milk bread filled with creamy Kyoto-style seasoned egg salad.',
      photo_uri: null,
      price_vnd: 48_000,
      kind: 'food',
      duration_min: null,
      includes_drink: false,
      sort_order: 1,
      active: true,
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      category_id: catFood.id,
      name_vi: 'Bánh mì Bơ Tỏi Phô Mai',
      name_en: 'Cream Cheese Garlic Bun',
      description_vi: 'Nướng nóng thơm lừng mùi bơ tỏi dịu và kem phô mai mềm.',
      description_en: 'Warm toasted brioche bun glazed with savory garlic butter and sweet cream cheese.',
      photo_uri: null,
      price_vnd: 45_000,
      kind: 'food',
      duration_min: null,
      includes_drink: false,
      sort_order: 2,
      active: true,
      updated_at: now,
    },

    // Cat Sessions & Approved Treats
    {
      id: generateUlid(),
      store_id: storeId,
      category_id: catSessions.id,
      name_vi: 'Gói Chơi Mèo 30 phút (kèm 1 nước)',
      name_en: '30-Min Cat Lounge (incl. 1 drink)',
      description_vi: 'Thư giãn 30 phút trong khu mèo kèm 1 đồ uống tiêu chuẩn.',
      description_en: '30 serene minutes in the cat lounge with 1 standard drink included.',
      photo_uri: null,
      price_vnd: 79_000,
      kind: 'session',
      duration_min: 30,
      includes_drink: true,
      sort_order: 1,
      active: true,
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      category_id: catSessions.id,
      name_vi: 'Gói Chơi Mèo 60 phút (kèm 1 nước)',
      name_en: '60-Min Cat Lounge (incl. 1 drink)',
      description_vi: 'Gói phổ biến nhất: 60 phút bên các bé mèo kèm 1 đồ uống tự chọn.',
      description_en: 'Our most popular 60-minute cat companion pass with 1 drink included.',
      photo_uri: null,
      price_vnd: 119_000,
      kind: 'session',
      duration_min: 60,
      includes_drink: true,
      sort_order: 2,
      active: true,
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      category_id: catSessions.id,
      name_vi: 'Gói Chơi Mèo 90 phút + Bánh',
      name_en: '90-Min Cat Lounge + Pastry',
      description_vi: '90 phút trọn vẹn kèm 1 đồ uống và 1 bánh quy Chân Mèo.',
      description_en: 'Extended 90-minute lounge pass with 1 drink and a cat-paw cookie.',
      photo_uri: null,
      price_vnd: 159_000,
      kind: 'session',
      duration_min: 90,
      includes_drink: true,
      sort_order: 3,
      active: true,
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      category_id: catSessions.id,
      name_vi: 'Súp thưởng Ciao Churu (Đã duyệt)',
      name_en: 'Approved Cat Treat (Ciao Churu)',
      description_vi: 'Snack dinh dưỡng được bác sĩ thú y duyệt — tối đa 2 gói/phiên.',
      description_en: 'Vet-approved lickable cat treat — capped to protect cat welfare.',
      photo_uri: null,
      price_vnd: 20_000,
      kind: 'treat',
      duration_min: null,
      includes_drink: false,
      sort_order: 4,
      active: true,
      updated_at: now,
    },
  ];

  // Link drink items to ice/sugar/upgrade modifiers
  const itemModifierGroups: MenuItemModifierGroup[] = [];
  for (const item of items) {
    if (item.kind === 'drink') {
      itemModifierGroups.push(
        { item_id: item.id, group_id: mgIce.id },
        { item_id: item.id, group_id: mgSugar.id },
        { item_id: item.id, group_id: mgUpgrade.id },
      );
    }
  }

  // 6 Adorable Demo Cats with Watercolor Portraits & Tiers
  const cats: Cat[] = [
    {
      id: generateUlid(),
      store_id: storeId,
      name: 'Mochi',
      breed: 'Ragdoll',
      tier: 'vip',
      status: 'on_floor',
      status_changed_at: now,
      rest_until: null,
      photo_uri: '/art/cat-mochi.jpg',
      tags: ['lap', 'gentle', 'calm'],
      bio_vi: 'Nàng Ragdoll lông bông mềm như mây, thích nằm gọn trên đùi nghe nhạc nhẹ.',
      bio_en: 'Cloud-soft Ragdoll who loves curling gently on warm laps.',
      favorite_treat: 'Ciao Churu Cá Ngừ',
      daily_treat_limit: 4,
      notes: 'Thích vuốt nhẹ dưới cằm.',
      active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      name: 'Matcha',
      breed: 'Scottish Fold',
      tier: 'vip',
      status: 'on_floor',
      status_changed_at: now,
      rest_until: null,
      photo_uri: '/art/cat-matcha.jpg',
      tags: ['calm', 'photogenic', 'curious'],
      bio_vi: 'Tai cụp má bánh bao, luôn tò mò nhìn khách pha trà matcha.',
      bio_en: 'Sweet round-cheeked Scottish Fold who calmly watches matcha being whisked.',
      favorite_treat: 'Thịt gà sấy lạnh',
      daily_treat_limit: 4,
      notes: 'Không bế đứng, thích ngồi bên cạnh.',
      active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      name: 'Yuzu',
      breed: 'Ginger Tabby',
      tier: 'standard',
      status: 'on_floor',
      status_changed_at: now,
      rest_until: null,
      photo_uri: '/art/cat-yuzu.jpg',
      tags: ['playful', 'curious', 'social'],
      bio_vi: 'Chàng mèo cam hướng ngoại, cực mê cần câu lông vũ và chào đón khách mới.',
      bio_en: 'Sunny ginger extrovert who greets guests and adores feather wands.',
      favorite_treat: 'Ciao Churu Gà Sò Điệp',
      daily_treat_limit: 5,
      notes: 'Rất thân thiện với trẻ em.',
      active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      name: 'Boba',
      breed: 'Tuxedo Shorthair',
      tier: 'standard',
      status: 'resting',
      status_changed_at: now,
      rest_until: new Date(Date.now() + 25 * 60_000).toISOString(),
      photo_uri: '/art/cat-boba.jpg',
      tags: ['chill', 'foodie', 'gentle'],
      bio_vi: 'Quý ông ria sữa béo tròn, ngủ ngon nhất vào khung giờ trưa.',
      bio_en: 'Chubby tuxedo gentleman with a tiny milk mustache and legendary naps.',
      favorite_treat: 'Súp thưởng Cá Hồi',
      daily_treat_limit: 3,
      notes: 'Đang theo chế độ ăn cân bằng — tối đa 3 snack/ngày.',
      active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      name: 'Kuro',
      breed: 'Bombay',
      tier: 'vip',
      status: 'on_floor',
      status_changed_at: now,
      rest_until: null,
      photo_uri: '/art/cat-kuro.jpg',
      tags: ['quiet', 'royal', 'lap'],
      bio_vi: 'Bộ lông đen mượt như nhung và đôi mắt mật ong, hợp với góc đọc sách yên tĩnh.',
      bio_en: 'Velvety black Bombay with honey-gold eyes, ideal for quiet reading corners.',
      favorite_treat: 'Cá khô Nhật không muối',
      daily_treat_limit: 4,
      notes: 'Ưa không gian yên tĩnh, tránh tiếng động mạnh.',
      active: true,
      created_at: now,
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      name: 'Bánh Mì',
      breed: 'British Shorthair',
      tier: 'kitten',
      status: 'on_floor',
      status_changed_at: now,
      rest_until: null,
      photo_uri: '/art/cat-banhmi.jpg',
      tags: ['kitten', 'playful', 'fluffy'],
      bio_vi: 'Bé mèo con màu quế tròn xoe, tò mò với mọi chiếc ly và quả bóng len.',
      bio_en: 'Playful cinnamon-cream kitten fascinated by yarn balls and sunbeams.',
      favorite_treat: 'Súp thưởng cho mèo con',
      daily_treat_limit: 2,
      notes: 'Mèo con — cần nghỉ sớm sau tối đa 40 phút chơi.',
      active: true,
      created_at: now,
      updated_at: now,
    },
  ];

  // Health records (including one due soon to exercise Welfare alerts cleanly)
  const healthRecords: CatHealthRecord[] = [
    {
      id: generateUlid(),
      cat_id: cats[0]!.id,
      type: 'vaccine',
      recorded_on: addDaysIsoDate(-350),
      due_on: addDaysIsoDate(10),
      note: 'Tiêm nhắc 4 bệnh hàng năm',
      created_at: now,
    },
    {
      id: generateUlid(),
      cat_id: cats[1]!.id,
      type: 'vet',
      recorded_on: addDaysIsoDate(-45),
      due_on: addDaysIsoDate(135),
      note: 'Khám định kỳ — sức khỏe tốt, cân nặng 4.2 kg',
      created_at: now,
    },
    {
      id: generateUlid(),
      cat_id: cats[5]!.id,
      type: 'vaccine',
      recorded_on: addDaysIsoDate(-25),
      due_on: addDaysIsoDate(6),
      note: 'Mũi nhắc mèo con lần 2',
      created_at: now,
    },
  ];

  // Starter Ingredients & Recipes (for Phase 4 margin & low-stock reporting)
  const ingCoffee: Ingredient = {
    id: generateUlid(),
    store_id: storeId,
    name: 'Hạt Cà phê Robusta/Arabica',
    unit: 'g',
    cost_per_unit_vnd: 280,
    reorder_level: 500,
    updated_at: now,
  };
  const ingMilk: Ingredient = {
    id: generateUlid(),
    store_id: storeId,
    name: 'Sữa tươi thanh trùng',
    unit: 'ml',
    cost_per_unit_vnd: 42,
    reorder_level: 2000,
    updated_at: now,
  };
  const ingCondensed: Ingredient = {
    id: generateUlid(),
    store_id: storeId,
    name: 'Sữa đặc có đường',
    unit: 'ml',
    cost_per_unit_vnd: 65,
    reorder_level: 1000,
    updated_at: now,
  };
  const ingMatcha: Ingredient = {
    id: generateUlid(),
    store_id: storeId,
    name: 'Bột Uji Matcha Ceremonial',
    unit: 'g',
    cost_per_unit_vnd: 2600,
    reorder_level: 100,
    updated_at: now,
  };
  const ingChuru: Ingredient = {
    id: generateUlid(),
    store_id: storeId,
    name: 'Tuýp Súp thưởng Ciao Churu',
    unit: 'pcs',
    cost_per_unit_vnd: 8500,
    reorder_level: 20,
    updated_at: now,
  };
  const ingredients = [ingCoffee, ingMilk, ingCondensed, ingMatcha, ingChuru];

  const recipeLines: RecipeLine[] = [
    // Cà phê sữa đá
    { id: generateUlid(), item_id: items[0]!.id, ingredient_id: ingCoffee.id, qty: 22, updated_at: now },
    { id: generateUlid(), item_id: items[0]!.id, ingredient_id: ingCondensed.id, qty: 35, updated_at: now },
    // Kyoto Matcha Latte
    { id: generateUlid(), item_id: items[4]!.id, ingredient_id: ingMatcha.id, qty: 4, updated_at: now },
    { id: generateUlid(), item_id: items[4]!.id, ingredient_id: ingMilk.id, qty: 180, updated_at: now },
    // Ciao Churu
    { id: generateUlid(), item_id: items[17]!.id, ingredient_id: ingChuru.id, qty: 1, updated_at: now },
  ];

  // Store Settings (configurable in rows, never hard-coded)
  const settings: Setting[] = [
    {
      id: generateUlid(),
      store_id: storeId,
      key: 'welfare',
      value_json: JSON.stringify(DEFAULT_WELFARE_SETTINGS),
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      key: 'overtime_rule',
      value_json: JSON.stringify(DEFAULT_OVERTIME_RULE),
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      key: 'cat_tiers',
      value_json: JSON.stringify(DEFAULT_CAT_TIERS),
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      key: 'security',
      value_json: JSON.stringify(DEFAULT_SECURITY_SETTINGS),
      updated_at: now,
    },
    {
      id: generateUlid(),
      store_id: storeId,
      key: 'loyalty',
      value_json: JSON.stringify({ vnd_per_point: 10_000, stamps_per_session: 1 }),
      updated_at: now,
    },
  ];

  return {
    store,
    users,
    tables,
    categories,
    items,
    modifierGroups,
    modifiers,
    itemModifierGroups,
    cats,
    healthRecords,
    ingredients,
    recipeLines,
    settings,
  };
}
