import { useState } from 'react';
import { Banknote, Coffee, PlusCircle, Timer, Trash2 } from 'lucide-react';
import {
  formatVnd,
  type CatTierMeta,
  type DiningTable,
  type MenuItem,
  type Shift,
  type Store,
  type User,
  type WelfareSettings,
} from '@meo/shared';
import { db } from '../db/database.ts';
import {
  recordCashPayment,
  voidOrder,
  type OrderWithDetails,
} from '../db/repositories/orderRepo.ts';
import type { SessionWithDetails } from '../db/repositories/sessionRepo.ts';
import type { CatWelfareSnapshot } from '../db/repositories/welfareRepo.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
import { CashPaymentModal } from './CashPaymentModal.tsx';
import { ManagerPinModal } from './ManagerPinModal.tsx';
import { PackagePickerModal } from './PackagePickerModal.tsx';
import { SessionsPanel } from './SessionsPanel.tsx';

interface TablesScreenProps {
  store: Store;
  user: User;
  activeShift: Shift | null;
  tables: DiningTable[];
  openOrders: OrderWithDetails[];
  items: MenuItem[];
  sessions: SessionWithDetails[];
  catSnapshots: CatWelfareSnapshot[];
  tierConfigs: CatTierMeta[];
  welfareSettings: WelfareSettings;
  defaultSubTab?: 'sessions' | 'tables';
  onStartOrderForTable: (tableId: string | null) => void;
  onOrdersMutated: (message: string) => Promise<void> | void;
}

export function TablesScreen({
  store,
  user,
  activeShift,
  tables,
  openOrders,
  items,
  sessions,
  catSnapshots,
  tierConfigs,
  welfareSettings,
  defaultSubTab = 'sessions',
  onStartOrderForTable,
  onOrdersMutated,
}: TablesScreenProps) {
  const { locale, t } = useI18n();
  const [subTab, setSubTab] = useState<'sessions' | 'tables'>(defaultSubTab);
  const [showPackagePicker, setShowPackagePicker] = useState(false);
  const [pickerTableId, setPickerTableId] = useState<string | null>(null);
  const [payingOrder, setPayingOrder] = useState<OrderWithDetails | null>(null);
  const [voidingOrder, setVoidingOrder] = useState<OrderWithDetails | null>(null);

  const sessionPackages = items.filter((i) => i.kind === 'session' && i.active);
  const drinks = items.filter((i) => i.kind === 'drink' && i.active);
  const treats = items.filter((i) => i.kind === 'treat' && i.active);
  const activeSessionCount = sessions.filter((s) => s.session.status !== 'ended').length;

  const openByTable = new Map<string, OrderWithDetails>();
  for (const entry of openOrders) {
    if (entry.order.table_id && !openByTable.has(entry.order.table_id)) {
      openByTable.set(entry.order.table_id, entry);
    }
  }

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Sub-tabs: Cat Sessions (S6/S8) | Tables */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
        <button
          type="button"
          className="tap-btn"
          style={{
            background: subTab === 'sessions' ? 'var(--wash-lavender-bg)' : 'var(--paper-card)',
            borderColor:
              subTab === 'sessions' ? 'var(--wash-lavender-ink)' : 'var(--paper-border-strong)',
            color: subTab === 'sessions' ? 'var(--wash-lavender-ink)' : 'var(--ink-secondary)',
            fontSize: '0.86rem',
          }}
          onClick={() => setSubTab('sessions')}
        >
          <Timer size={17} />
          <span>
            {t.sessions.tabSessions} ({activeSessionCount})
          </span>
        </button>
        <button
          type="button"
          className="tap-btn"
          style={{
            background: subTab === 'tables' ? 'var(--wash-matcha-bg)' : 'var(--paper-card)',
            borderColor:
              subTab === 'tables' ? 'var(--wash-matcha-ink)' : 'var(--paper-border-strong)',
            color: subTab === 'tables' ? 'var(--wash-matcha-ink)' : 'var(--ink-secondary)',
            fontSize: '0.86rem',
          }}
          onClick={() => setSubTab('tables')}
        >
          <Coffee size={17} />
          <span>
            {t.sessions.tabTables} ({openOrders.length})
          </span>
        </button>
      </div>

      {subTab === 'sessions' ? (
        <SessionsPanel
          store={store}
          user={user}
          activeShift={activeShift}
          tables={tables}
          treats={treats}
          sessions={sessions}
          catSnapshots={catSnapshots}
          tierConfigs={tierConfigs}
          welfareSettings={welfareSettings}
          onOpenNewSession={() => {
            setPickerTableId(null);
            setShowPackagePicker(true);
          }}
          onMutated={onOrdersMutated}
        />
      ) : (
        <>
          <div>
            <h2 style={{ fontSize: '1.3rem' }}>{t.tables.title}</h2>
            <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
              {t.tables.subtitle}
            </p>
          </div>

          <div className="tables-grid">
        {/* Takeaway Counter Tile */}
        <article className="paper-card table-tile" style={{ background: 'var(--wash-espresso-bg)' }}>
          <div>
            <span className="wash-pill wash-espresso">
              <Coffee size={14} />
              {t.sell.takeaway}
            </span>
            <p style={{ margin: '10px 0 0', fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
              {t.tables.takeawayDesc}
            </p>
          </div>
          <button
            type="button"
            className="tap-btn tap-btn-primary"
            onClick={() => onStartOrderForTable(null)}
          >
            <PlusCircle size={18} />
            <span>{t.tables.openTicket}</span>
          </button>
        </article>

        {/* Dining Tables */}
        {tables.map((table) => {
          const openEntry = openByTable.get(table.id);
          return (
            <article
              key={table.id}
              className="paper-card table-tile"
              style={{
                borderColor: openEntry ? 'var(--wash-peach-border)' : 'var(--paper-border)',
                background: openEntry ? 'rgba(249, 230, 218, 0.32)' : 'var(--paper-card)',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                  <strong className="font-display" style={{ fontSize: '1.05rem' }}>
                    {table.label}
                  </strong>
                  <span className={`wash-pill ${openEntry ? 'wash-peach' : 'wash-matcha'}`}>
                    {openEntry ? t.tables.statusOpen : t.tables.statusFree}
                  </span>
                </div>

                {openEntry && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>
                    <div className="tabular-nums" style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--ink-primary)' }}>
                      {formatVnd(openEntry.order.total_vnd, locale)}
                    </div>
                    <div>
                      {openEntry.lines.map((l) => `${l.qty}× ${l.name_snapshot}`).join(', ')}
                    </div>
                  </div>
                )}
              </div>

              {openEntry ? (
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="tap-btn tap-btn-primary"
                    style={{ flex: 2, fontSize: '0.82rem', padding: '8px 10px' }}
                    onClick={() => setPayingOrder(openEntry)}
                  >
                    <Banknote size={16} />
                    <span>{t.tables.payOpenOrder}</span>
                  </button>
                  <button
                    type="button"
                    className="tap-btn"
                    aria-label={t.tables.voidOpenOrder}
                    style={{
                      minWidth: '48px',
                      padding: '8px',
                      color: 'var(--wash-rose-ink)',
                      borderColor: 'var(--wash-rose-border)',
                    }}
                    onClick={() => setVoidingOrder(openEntry)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <button
                    type="button"
                    className="tap-btn"
                    style={{ fontSize: '0.82rem', padding: '6px 10px' }}
                    onClick={() => onStartOrderForTable(table.id)}
                  >
                    <PlusCircle size={16} />
                    <span>{t.tables.openTicket}</span>
                  </button>
                  <button
                    type="button"
                    className="tap-btn"
                    style={{
                      fontSize: '0.78rem',
                      padding: '6px 10px',
                      background: 'var(--wash-lavender-bg)',
                      borderColor: 'var(--wash-lavender-border)',
                      color: 'var(--wash-lavender-ink)',
                    }}
                    onClick={() => {
                      setPickerTableId(table.id);
                      setShowPackagePicker(true);
                    }}
                  >
                    <Timer size={15} />
                    <span>{t.sessions.startNewBtn}</span>
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>
        </>
      )}

      {showPackagePicker && (
        <PackagePickerModal
          store={store}
          user={user}
          activeShift={activeShift}
          tables={tables}
          sessionPackages={sessionPackages}
          drinks={drinks}
          treats={treats}
          catSnapshots={catSnapshots}
          tierConfigs={tierConfigs}
          welfareSettings={welfareSettings}
          initialTableId={pickerTableId}
          onClose={() => setShowPackagePicker(false)}
          onStarted={async (msg) => {
            setShowPackagePicker(false);
            setSubTab('sessions');
            await onOrdersMutated(msg);
          }}
        />
      )}

      {payingOrder && (
        <CashPaymentModal
          store={store}
          totalVnd={payingOrder.order.total_vnd}
          tableLabel={
            tables.find((tb) => tb.id === payingOrder.order.table_id)?.label ?? t.sell.takeaway
          }
          shiftId={activeShift?.id ?? null}
          onEnsureOpenOrder={async () => payingOrder.order.id}
          onClose={() => setPayingOrder(null)}
          onConfirmCash={async (tenderedVnd) => {
            const { payment } = await recordCashPayment(db, {
              orderId: payingOrder.order.id,
              shiftId: activeShift?.id ?? null,
              userId: user.id,
              tenderedVnd,
            });
            setPayingOrder(null);
            const changeMsg =
              (payment.change_vnd ?? 0) > 0
                ? ` · ${t.sell.changeDueLabel}: ${formatVnd(payment.change_vnd ?? 0, locale)}`
                : '';
            onOrdersMutated(`${t.sell.paidSuccess}${changeMsg}`);
          }}
          onQrPaymentConfirmed={(msg) => {
            setPayingOrder(null);
            onOrdersMutated(msg);
          }}
        />
      )}

      {voidingOrder && (
        <ManagerPinModal
          mode="void"
          storeId={store.id}
          onClose={() => setVoidingOrder(null)}
          onAuthorized={async ({ manager, reason }) => {
            await voidOrder(db, {
              orderId: voidingOrder.order.id,
              userId: manager.id,
              reason,
            });
            setVoidingOrder(null);
            onOrdersMutated(`${t.shifts.statusVoid}: ${reason}`);
          }}
        />
      )}
    </section>
  );
}
