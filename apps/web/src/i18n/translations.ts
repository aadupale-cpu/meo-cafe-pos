export type Locale = 'vi' | 'en';

export const translations = {
  vi: {
    app: {
      phaseBadge: 'Giai đoạn 1A · Nền tảng ngoại tuyến',
      demoBadge: 'Hồ sơ Demo mẫu',
      offlineReady: 'Sẵn sàng ngoại tuyến (PWA)',
      offlineMode: 'Đang ngoại tuyến',
      onlineMode: 'Đang kết nối',
      localDbReady: 'Cơ sở dữ liệu cục bộ sẵn sàng',
      loading: 'Đang chuẩn bị tiệm mèo...',
    },
    shell: {
      heroTitle: 'Không gian POS & Chăm sóc Mèo',
      heroSubtitle:
        'Thiết kế màu nước Kyoto Matcha & Giấy Mỹ Thuật — hoạt động 100% ngoại tuyến, sẵn sàng tùy biến cho tiệm của bạn.',
      statsHeading: 'Dữ liệu mẫu cục bộ (IndexedDB)',
      categories: 'Danh mục',
      menuItems: 'Món & Gói',
      tables: 'Bàn phục vụ',
      cats: 'Bé mèo',
      staff: 'Nhân sự',
      pendingSync: 'Hàng đợi đồng bộ',
      catsPreviewHeading: 'Đội hình mèo mẫu (Có phân hạng & Phúc lợi)',
      gachaTeaserTitle: 'Quay Mèo Ngẫu Nhiên (Gacha)',
      gachaTeaserBody:
        'Dành cho khách chưa biết chọn bé nào — luôn tôn trọng giới hạn giờ chơi & giờ nghỉ của mèo.',
      nextPhaseNote:
        'Giai đoạn tiếp theo (1B): Đăng nhập mã PIN, màn hình Bán hàng, Thu tiền mặt, Ca làm việc & Tùy chỉnh thực đơn.',
    },
    catStatus: {
      on_floor: 'Đang trên sàn',
      resting: 'Đang nghỉ ngơi',
      off: 'Tạm nghỉ',
    },
    catTier: {
      kitten: 'Mèo con',
      standard: 'Bạn thân',
      vip: 'Sao quán',
    },
    lang: {
      vi: 'VI',
      en: 'EN',
    },
  },
  en: {
    app: {
      phaseBadge: 'Phase 1A · Offline Foundation',
      demoBadge: 'Demo Template Profile',
      offlineReady: 'Offline Ready (PWA)',
      offlineMode: 'Offline',
      onlineMode: 'Online',
      localDbReady: 'Local database ready',
      loading: 'Preparing the cat cafe...',
    },
    shell: {
      heroTitle: 'Cat Cafe POS & Companion Studio',
      heroSubtitle:
        'Kyoto Matcha & Paper watercolor interface — 100% offline-first, ready to white-label for your cafe.',
      statsHeading: 'Seeded Local Data (IndexedDB)',
      categories: 'Categories',
      menuItems: 'Menu & Passes',
      tables: 'Tables',
      cats: 'Resident Cats',
      staff: 'Staff Accounts',
      pendingSync: 'Sync Outbox',
      catsPreviewHeading: 'Demo Cat Roster (Tiered & Welfare-Tracked)',
      gachaTeaserTitle: 'Mystery Cat Gacha',
      gachaTeaserBody:
        'For undecided guests — strictly respects each cat’s live floor-time and rest limits.',
      nextPhaseNote:
        'Next up (Phase 1B): Staff PIN sign-in, Sell screen, Cash checkout, Shifts, CSV export & Menu editor.',
    },
    catStatus: {
      on_floor: 'On floor',
      resting: 'Resting',
      off: 'Off',
    },
    catTier: {
      kitten: 'Kitten',
      standard: 'Classic',
      vip: 'Star VIP',
    },
    lang: {
      vi: 'VI',
      en: 'EN',
    },
  },
} as const;

export type TranslationBundle = (typeof translations)[Locale];
