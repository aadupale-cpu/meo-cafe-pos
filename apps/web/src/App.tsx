import { useCallback, useEffect, useState } from 'react';
import {
  Cat as CatIcon,
  CheckCircle2,
  ClipboardList,
  Coffee,
  Grid2X2,
  HeartPulse,
  LogOut,
  Sliders,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  DEFAULT_CAT_TIERS,
  DEFAULT_OVERTIME_RULE,
  DEFAULT_SECURITY_SETTINGS,
  DEFAULT_WELFARE_SETTINGS,
  type Cat,
  type CatShift,
  type CatTierMeta,
  type DiningTable,
  type MenuCategory,
  type MenuItem,
  type MenuItemModifierGroup,
  type Modifier,
  type ModifierGroup,
  type OvertimeRule,
  type SecuritySettings,
  type Shift,
  type Store,
  type User,
  type WelfareSettings,
} from '@meo/shared';
import { CatsScreen } from './components/CatsScreen.tsx';
import { CustomizeScreen } from './components/CustomizeScreen.tsx';
import { PackagePickerModal } from './components/PackagePickerModal.tsx';
import { PinSignInScreen } from './components/PinSignInScreen.tsx';
import { SellScreen } from './components/SellScreen.tsx';
import { ShiftsOrdersScreen } from './components/ShiftsOrdersScreen.tsx';
import { TablesScreen } from './components/TablesScreen.tsx';
import { WelfareScreen } from './components/WelfareScreen.tsx';
import { db } from './db/database.ts';
import { getSecuritySettings } from './db/repositories/authRepo.ts';
import {
  listRecentOrdersWithDetails,
  type OrderWithDetails,
} from './db/repositories/orderRepo.ts';
import {
  getOvertimeRule,
  listSessionsWithDetails,
  type SessionWithDetails,
} from './db/repositories/sessionRepo.ts';
import { getOpenShift, listRecentShifts } from './db/repositories/shiftRepo.ts';
import {
  loadStoreWelfareSnapshots,
  type CatWelfareSnapshot,
} from './db/repositories/welfareRepo.ts';
import { seedDatabaseIfEmpty } from './db/seed.ts';
import { useI18n } from './i18n/I18nContext.tsx';
import { assetUrl } from './utils/assetUrl.ts';

type NavTab = 'sell' | 'tables' | 'cats' | 'welfare' | 'shifts' | 'customize';

interface LoadedData {
  ready: boolean;
  store: Store | null;
  users: User[];
  tables: DiningTable[];
  categories: MenuCategory[];
  items: MenuItem[];
  allItems: MenuItem[];
  modifierGroups: ModifierGroup[];
  modifiers: Modifier[];
  itemModifierLinks: MenuItemModifierGroup[];
  activeShift: Shift | null;
  recentShifts: Shift[];
  recentOrders: OrderWithDetails[];
  security: SecuritySettings;
  welfareSettings: WelfareSettings;
  overtimeRule: OvertimeRule;
  tierConfigs: CatTierMeta[];
  catSnapshots: CatWelfareSnapshot[];
  todayCatShifts: CatShift[];
  sessions: SessionWithDetails[];
}

export function App() {
  const { locale, setLocale, t } = useI18n();
  const [online, setOnline] = useState<boolean>(() => globalThis.navigator?.onLine ?? true);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [idleSignedOut, setIdleSignedOut] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>('sell');
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [selectedCompanionCat, setSelectedCompanionCat] = useState<Cat | null>(null);
  const [quickSessionCat, setQuickSessionCat] = useState<Cat | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [data, setData] = useState<LoadedData>({
    ready: false,
    store: null,
    users: [],
    tables: [],
    categories: [],
    items: [],
    allItems: [],
    modifierGroups: [],
    modifiers: [],
    itemModifierLinks: [],
    activeShift: null,
    recentShifts: [],
    recentOrders: [],
    security: DEFAULT_SECURITY_SETTINGS,
    welfareSettings: DEFAULT_WELFARE_SETTINGS,
    overtimeRule: DEFAULT_OVERTIME_RULE,
    tierConfigs: DEFAULT_CAT_TIERS,
    catSnapshots: [],
    todayCatShifts: [],
    sessions: [],
  });

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3400);
    return () => window.clearTimeout(id);
  }, [toast]);

  const reloadLocalData = useCallback(async () => {
    await seedDatabaseIfEmpty(db);
    const store = await db.stores.toCollection().first();
    if (!store) return;

    const [
      users,
      tables,
      categories,
      allItems,
      modifierGroups,
      modifiers,
      itemModifierLinks,
      activeShift,
      recentShifts,
      recentOrders,
      security,
      welfareBundle,
      overtimeRule,
      sessions,
    ] = await Promise.all([
      db.users.where('store_id').equals(store.id).toArray(),
      db.dining_tables.where('store_id').equals(store.id).toArray(),
      db.menu_categories.where('store_id').equals(store.id).sortBy('sort_order'),
      db.menu_items.where('store_id').equals(store.id).sortBy('sort_order'),
      db.modifier_groups.where('store_id').equals(store.id).toArray(),
      db.modifiers.toArray(),
      db.menu_item_modifier_groups.toArray(),
      getOpenShift(db, store.id),
      listRecentShifts(db, store.id),
      listRecentOrdersWithDetails(db, store.id),
      getSecuritySettings(db, store.id),
      loadStoreWelfareSnapshots(db, store.id),
      getOvertimeRule(db, store.id),
      listSessionsWithDetails(db, store.id),
    ]);

    setData({
      ready: true,
      store,
      users,
      tables: tables.filter((tb) => tb.active),
      categories: categories.filter((c) => c.active),
      items: allItems.filter((i) => i.active),
      allItems,
      modifierGroups,
      modifiers,
      itemModifierLinks,
      activeShift,
      recentShifts,
      recentOrders,
      security,
      welfareSettings: welfareBundle.settings,
      overtimeRule,
      tierConfigs: welfareBundle.tierConfigs,
      catSnapshots: welfareBundle.snapshots,
      todayCatShifts: welfareBundle.todayShifts,
      sessions,
    });
  }, []);

  useEffect(() => {
    void reloadLocalData();
  }, [reloadLocalData]);

  // Refresh welfare timestamp-derived snapshots every 15s while signed in
  useEffect(() => {
    if (!currentUser) return;
    const id = window.setInterval(() => {
      void reloadLocalData();
    }, 15_000);
    return () => window.clearInterval(id);
  }, [currentUser, reloadLocalData]);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Configurable idle auto sign-out
  useEffect(() => {
    if (!currentUser) return;
    const idleMs = Math.max(1, data.security.idle_signout_min) * 60_000;
    let timeoutId = window.setTimeout(() => {
      setCurrentUser(null);
      setIdleSignedOut(true);
    }, idleMs);

    const resetTimer = () => {
      window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(() => {
        setCurrentUser(null);
        setIdleSignedOut(true);
      }, idleMs);
    };

    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart'];
    for (const ev of events) window.addEventListener(ev, resetTimer, { passive: true });
    return () => {
      window.clearTimeout(timeoutId);
      for (const ev of events) window.removeEventListener(ev, resetTimer);
    };
  }, [currentUser, data.security.idle_signout_min]);

  if (!data.ready || !data.store) {
    return (
      <main className="pin-screen">
        <div className="paper-card pin-card">
          <div className="pin-mascot">
            <img src={assetUrl('/art/mascot-coffee-cat.jpg')} alt="Loading" className="watercolor-art" />
          </div>
          <p style={{ margin: 0, color: 'var(--ink-secondary)' }}>{t.app.loading}</p>
        </div>
      </main>
    );
  }

  if (!currentUser) {
    return (
      <PinSignInScreen
        store={data.store}
        users={data.users}
        idleNotice={idleSignedOut}
        onSignedIn={(signedInUser) => {
          setIdleSignedOut(false);
          setCurrentUser(signedInUser);
          setActiveTab('sell');
        }}
      />
    );
  }

  const canViewCustomize = currentUser.role === 'owner' || currentUser.role === 'manager';
  const openOrders = data.recentOrders.filter((o) => o.order.status === 'open');
  const welfareAlertCount = data.catSnapshots.reduce((sum, s) => sum + s.alerts.length, 0);

  return (
    <div className="pos-layout">
      {/* Toast Notification */}
      {toast && (
        <div className="toast-banner" role="status">
          <CheckCircle2 size={18} />
          <span>{toast}</span>
        </div>
      )}

      {/* Role-Aware Responsive Navigation */}
      <nav className="pos-nav" aria-label="Main navigation">
        <div className="pos-nav-brand">
          <img
            src={assetUrl(data.store.logo_uri)}
            alt={data.store.name}
            className="watercolor-art"
            style={{ width: '40px', height: '40px', borderRadius: '50%' }}
          />
          <div style={{ minWidth: 0 }}>
            <div className="font-display" style={{ fontWeight: 700, fontSize: '0.95rem', lineHeight: 1.2 }}>
              {data.store.name}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
              {currentUser.display_name}
            </div>
          </div>
        </div>

        <button
          type="button"
          className="pos-nav-btn"
          aria-current={activeTab === 'sell' ? 'page' : undefined}
          onClick={() => setActiveTab('sell')}
        >
          <Coffee size={20} />
          <span>{t.nav.sell}</span>
        </button>

        <button
          type="button"
          className="pos-nav-btn"
          aria-current={activeTab === 'tables' ? 'page' : undefined}
          onClick={() => setActiveTab('tables')}
        >
          <Grid2X2 size={20} />
          <span>{t.nav.tables}</span>
          {openOrders.length > 0 && <em className="nav-badge-dot">{openOrders.length}</em>}
        </button>

        <button
          type="button"
          className="pos-nav-btn"
          aria-current={activeTab === 'cats' ? 'page' : undefined}
          onClick={() => setActiveTab('cats')}
        >
          <CatIcon size={20} />
          <span>{t.nav.cats}</span>
        </button>

        <button
          type="button"
          className="pos-nav-btn"
          aria-current={activeTab === 'welfare' ? 'page' : undefined}
          onClick={() => setActiveTab('welfare')}
        >
          <HeartPulse size={20} />
          <span>{t.nav.welfare}</span>
          {welfareAlertCount > 0 && <em className="nav-badge-dot">{welfareAlertCount}</em>}
        </button>

        <button
          type="button"
          className="pos-nav-btn"
          aria-current={activeTab === 'shifts' ? 'page' : undefined}
          onClick={() => setActiveTab('shifts')}
        >
          <ClipboardList size={20} />
          <span>{t.nav.shifts}</span>
        </button>

        {canViewCustomize && (
          <button
            type="button"
            className="pos-nav-btn"
            aria-current={activeTab === 'customize' ? 'page' : undefined}
            onClick={() => setActiveTab('customize')}
          >
            <Sliders size={20} />
            <span>{t.nav.customize}</span>
          </button>
        )}
      </nav>

      {/* Main Content Workspace */}
      <div className="pos-main">
        <header className="pos-header">
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', minWidth: 0 }}>
            <strong className="font-display" style={{ fontSize: '0.98rem' }}>
              {data.store.name}
            </strong>
            <button
              type="button"
              className={`wash-pill ${data.activeShift ? 'wash-matcha' : 'wash-peach'}`}
              style={{ cursor: 'pointer', padding: '5px 10px', fontSize: '0.75rem' }}
              onClick={() => setActiveTab('shifts')}
            >
              {data.activeShift ? t.app.shiftOpenBadge : t.app.noShiftBadge}
            </button>
            <span
              className={`wash-pill ${online ? 'wash-espresso' : 'wash-lavender'}`}
              style={{ padding: '5px 8px', fontSize: '0.75rem' }}
              title={online ? t.app.onlineMode : t.app.offlineMode}
            >
              {online ? <Wifi size={13} /> : <WifiOff size={13} />}
              <span className="hide-mobile">
                {online ? t.app.onlineMode : t.app.offlineMode}
              </span>
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <div className="lang-switch" role="group" aria-label="Language">
              <button
                type="button"
                style={{ minHeight: '34px', minWidth: '38px', fontSize: '0.76rem' }}
                aria-pressed={locale === 'vi'}
                onClick={() => setLocale('vi')}
              >
                {t.lang.vi}
              </button>
              <button
                type="button"
                style={{ minHeight: '34px', minWidth: '38px', fontSize: '0.76rem' }}
                aria-pressed={locale === 'en'}
                onClick={() => setLocale('en')}
              >
                {t.lang.en}
              </button>
            </div>
            <button
              type="button"
              className="tap-btn"
              aria-label={t.app.signOut}
              style={{ minHeight: '40px', minWidth: '40px', padding: '6px 10px', fontSize: '0.78rem' }}
              onClick={() => setCurrentUser(null)}
            >
              <LogOut size={16} />
              <span className="hide-mobile">{t.app.signOut}</span>
            </button>
          </div>
        </header>

        <main className="pos-content">
          {activeTab === 'sell' && (
            <SellScreen
              store={data.store}
              user={currentUser}
              activeShift={data.activeShift}
              categories={data.categories}
              items={data.items}
              modifierGroups={data.modifierGroups}
              modifiers={data.modifiers}
              itemModifierLinks={data.itemModifierLinks}
              tables={data.tables}
              cats={data.catSnapshots.map((s) => s.cat)}
              selectedTableId={selectedTableId}
              selectedCompanionCat={selectedCompanionCat}
              onClearCompanionCat={() => setSelectedCompanionCat(null)}
              onSelectTable={setSelectedTableId}
              onOrderCompleted={async (msg) => {
                setSelectedCompanionCat(null);
                await reloadLocalData();
                showToast(msg);
              }}
            />
          )}

          {activeTab === 'tables' && (
            <TablesScreen
              store={data.store}
              user={currentUser}
              activeShift={data.activeShift}
              tables={data.tables}
              openOrders={openOrders}
              items={data.items}
              sessions={data.sessions}
              catSnapshots={data.catSnapshots}
              tierConfigs={data.tierConfigs}
              welfareSettings={data.welfareSettings}
              onStartOrderForTable={(tableId) => {
                setSelectedTableId(tableId);
                setActiveTab('sell');
              }}
              onOrdersMutated={async (msg) => {
                await reloadLocalData();
                showToast(msg);
              }}
            />
          )}

          {activeTab === 'cats' && (
            <CatsScreen
              storeId={data.store.id}
              user={currentUser}
              snapshots={data.catSnapshots}
              todayShifts={data.todayCatShifts}
              welfareSettings={data.welfareSettings}
              tierConfigs={data.tierConfigs}
              onMutated={async (msg) => {
                await reloadLocalData();
                showToast(msg);
              }}
              onPickCatForSell={(cat) => {
                setQuickSessionCat(cat);
                setSelectedCompanionCat(cat);
              }}
            />
          )}

          {activeTab === 'welfare' && (
            <WelfareScreen
              storeId={data.store.id}
              user={currentUser}
              snapshots={data.catSnapshots}
              todayShifts={data.todayCatShifts}
              welfareSettings={data.welfareSettings}
              tierConfigs={data.tierConfigs}
              overtimeRule={data.overtimeRule}
              onMutated={async (msg) => {
                await reloadLocalData();
                showToast(msg);
              }}
            />
          )}

          {activeTab === 'shifts' && (
            <ShiftsOrdersScreen
              store={data.store}
              user={currentUser}
              users={data.users}
              tables={data.tables}
              cats={data.catSnapshots.map((s) => s.cat)}
              items={data.allItems}
              activeShift={data.activeShift}
              recentShifts={data.recentShifts}
              recentOrders={data.recentOrders}
              onChanged={async (msg) => {
                await reloadLocalData();
                showToast(msg);
              }}
            />
          )}

          {activeTab === 'customize' && canViewCustomize && (
            <CustomizeScreen
              store={data.store}
              user={currentUser}
              categories={data.categories}
              items={data.allItems}
              securitySettings={data.security}
              onSaved={async (msg) => {
                await reloadLocalData();
                showToast(msg);
              }}
            />
          )}
        </main>
      </div>

      {/* Quick Package Picker launched from Cats / Mystery Cat Gacha */}
      {quickSessionCat && (
        <PackagePickerModal
          store={data.store}
          user={currentUser}
          activeShift={data.activeShift}
          tables={data.tables}
          sessionPackages={data.items.filter((i) => i.kind === 'session')}
          drinks={data.items.filter((i) => i.kind === 'drink')}
          treats={data.items.filter((i) => i.kind === 'treat')}
          catSnapshots={data.catSnapshots}
          tierConfigs={data.tierConfigs}
          welfareSettings={data.welfareSettings}
          initialCatId={quickSessionCat.id}
          onClose={() => setQuickSessionCat(null)}
          onStarted={async (msg) => {
            setQuickSessionCat(null);
            setActiveTab('tables');
            await reloadLocalData();
            showToast(msg);
          }}
        />
      )}
    </div>
  );
}
