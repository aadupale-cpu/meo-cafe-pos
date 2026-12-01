import { useEffect, useState } from 'react';
import { AlertTriangle, Clock, Download, PlayCircle, ShieldCheck, StopCircle, Trash2 } from 'lucide-react';
import {
  formatStoreDateTime,
  formatVnd,
  type BankEvent,
  type Cat,
  type DiningTable,
  type MenuItem,
  type Payment,
  type Shift,
  type Store,
  type User,
} from '@meo/shared';
import { db } from '../db/database.ts';
import { voidOrder, type OrderWithDetails } from '../db/repositories/orderRepo.ts';
import {
  listLocalBankReviewItems,
  manualConfirmQrPaymentLocal,
} from '../db/repositories/paymentRepo.ts';
import {
  closeShift,
  computeShiftCashSummary,
  openShift,
  recordCashMovement,
  type ShiftCashSummary,
} from '../db/repositories/shiftRepo.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
import {
  fetchServerBankReview,
  notifyServerManualConfirm,
} from '../utils/apiClient.ts';
import { exportStoreOrdersCsv, triggerCsvDownload } from '../utils/csvExport.ts';
import { LoyaltyPanel } from './LoyaltyPanel.tsx';
import { ManagerPinModal } from './ManagerPinModal.tsx';
import { OwnerDashboardPanel } from './OwnerDashboardPanel.tsx';
import { StockRecipesPanel } from './StockRecipesPanel.tsx';

interface ShiftsOrdersScreenProps {
  store: Store;
  user: User;
  users: User[];
  tables: DiningTable[];
  cats?: Cat[];
  items?: MenuItem[];
  activeShift: Shift | null;
  recentShifts: Shift[];
  recentOrders: OrderWithDetails[];
  onChanged: (message: string) => void;
}

export function ShiftsOrdersScreen({
  store,
  user,
  users,
  tables,
  cats = [],
  items = [],
  activeShift,
  recentShifts,
  recentOrders,
  onChanged,
}: ShiftsOrdersScreenProps) {
  const { locale, t } = useI18n();
  const [subTab, setSubTab] = useState<'shifts' | 'dashboard' | 'stock' | 'loyalty'>('shifts');
  const [refreshKey, setRefreshKey] = useState(0);
  const [openingCash, setOpeningCash] = useState<number>(500_000);
  const [countedCash, setCountedCash] = useState<number>(0);
  const [summary, setSummary] = useState<ShiftCashSummary | null>(null);

  const [pettyKind, setPettyKind] = useState<'cash_out' | 'cash_in'>('cash_out');
  const [pettyAmount, setPettyAmount] = useState<number>(20_000);
  const [pettyReason, setPettyReason] = useState('');
  const [voidTarget, setVoidTarget] = useState<OrderWithDetails | null>(null);
  const [reviewEvents, setReviewEvents] = useState<BankEvent[]>([]);
  const [reviewPayments, setReviewPayments] = useState<Payment[]>([]);
  const [manualConfirmPayment, setManualConfirmPayment] = useState<Payment | null>(null);

  const canExport = user.role === 'manager' || user.role === 'owner';
  const userMap = new Map(users.map((u) => [u.id, u.display_name]));
  const tableMap = new Map(tables.map((tb) => [tb.id, tb.label]));

  useEffect(() => {
    if (!canExport) return;
    let active = true;
    (async () => {
      const [localReview, serverReview] = await Promise.all([
        listLocalBankReviewItems(db),
        fetchServerBankReview(),
      ]);
      if (!active) return;

      const eventMap = new Map<string, BankEvent>();
      for (const ev of localReview.bankEvents) eventMap.set(ev.id, ev);
      for (const ev of serverReview?.bankEvents ?? []) eventMap.set(ev.id, ev);
      setReviewEvents(
        Array.from(eventMap.values()).sort((a, b) => b.received_at.localeCompare(a.received_at)),
      );

      const payMap = new Map<string, Payment>();
      for (const p of localReview.needsReviewPayments) payMap.set(p.id, p);
      for (const p of serverReview?.payments ?? []) payMap.set(p.id, p);
      setReviewPayments(
        Array.from(payMap.values()).sort((a, b) => b.created_at.localeCompare(a.created_at)),
      );
    })();
    return () => {
      active = false;
    };
  }, [canExport, recentOrders]);

  useEffect(() => {
    let active = true;
    if (!activeShift) {
      setSummary(null);
      return;
    }
    computeShiftCashSummary(db, activeShift.id).then((res) => {
      if (active) {
        setSummary(res);
        setCountedCash(res.expectedCashVnd);
      }
    });
    return () => {
      active = false;
    };
  }, [activeShift, recentOrders]);

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    await openShift(db, {
      storeId: store.id,
      userId: user.id,
      openingCashVnd: openingCash,
    });
    onChanged(t.app.shiftOpenBadge);
  };

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShift) return;
    const { varianceVnd } = await closeShift(db, {
      shiftId: activeShift.id,
      closingCashVnd: countedCash,
    });
    const sign = varianceVnd > 0 ? '+' : '';
    onChanged(`${t.shifts.closeShiftBtn} (${t.shifts.varianceLabel}: ${sign}${formatVnd(varianceVnd, locale)})`);
  };

  const handleAddMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShift || !pettyReason.trim() || pettyAmount <= 0) return;
    await recordCashMovement(db, {
      shiftId: activeShift.id,
      userId: user.id,
      kind: pettyKind,
      amountVnd: pettyAmount,
      reason: pettyReason.trim(),
    });
    setPettyReason('');
    onChanged(`${pettyKind === 'cash_in' ? t.shifts.cashIn : t.shifts.cashOut}: ${formatVnd(pettyAmount, locale)}`);
  };

  const handleExportCsv = async () => {
    const { csv } = await exportStoreOrdersCsv(db, store.id, locale);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerCsvDownload(`meo-cafe-orders-${stamp}.csv`, csv);
    onChanged(t.shifts.exportedToast);
  };

  const liveVariance = summary ? countedCash - summary.expectedCashVnd : 0;

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Manager / Owner Segmented Tabs: Shifts | Dashboard (S4) | Stock & Recipes | Loyalty */}
      {canExport && (
        <div className="category-strip" role="tablist">
          {(
            [
              ['shifts', t.dashboard.tabShifts],
              ['dashboard', t.dashboard.tabOwner],
              ['stock', t.dashboard.tabStock],
              ['loyalty', t.dashboard.tabLoyalty],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={subTab === id}
              className="cat-tab"
              onClick={() => setSubTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {subTab === 'dashboard' && canExport ? (
        <OwnerDashboardPanel storeId={store.id} refreshKey={refreshKey + recentOrders.length} />
      ) : subTab === 'stock' && canExport ? (
        <StockRecipesPanel
          storeId={store.id}
          items={items}
          onMutated={(msg) => {
            setRefreshKey((k) => k + 1);
            onChanged(msg);
          }}
        />
      ) : subTab === 'loyalty' && canExport ? (
        <LoyaltyPanel
          storeId={store.id}
          user={user}
          cats={cats}
          onMutated={(msg) => {
            setRefreshKey((k) => k + 1);
            onChanged(msg);
          }}
        />
      ) : (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
            <h2 style={{ fontSize: '1.35rem' }}>{t.shifts.title}</h2>
            {canExport && (
              <button type="button" className="tap-btn" onClick={handleExportCsv}>
                <Download size={18} />
                <span>{t.shifts.exportCsvBtn}</span>
              </button>
            )}
          </div>

      {/* Shift Clock-In / Active Reconciliation Card */}
      {!activeShift ? (
        <form className="paper-card" style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }} onSubmit={handleOpenShift}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Clock size={20} color="var(--wash-matcha-ink)" />
            <h3 style={{ fontSize: '1.1rem' }}>{t.shifts.openShiftTitle}</h3>
          </div>
          <label className="field-label">
            <span>{t.shifts.openingCash}</span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              step={10_000}
              className="field-input tabular-nums"
              value={openingCash}
              onChange={(e) => setOpeningCash(Math.max(0, Math.trunc(Number(e.target.value) || 0)))}
            />
          </label>
          <button type="submit" className="tap-btn tap-btn-primary" style={{ alignSelf: 'flex-start' }}>
            <PlayCircle size={18} />
            <span>{t.shifts.startShiftBtn}</span>
          </button>
        </form>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: '14px' }}>
          {/* Active Shift Reconciliation */}
          <form
            className="paper-card"
            style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }}
            onSubmit={handleCloseShift}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: '1.08rem' }}>{t.shifts.activeShiftTitle}</h3>
              <span className="wash-pill wash-matcha">{t.app.shiftOpenBadge}</span>
            </div>
            <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
              {t.shifts.startedAt}: {formatStoreDateTime(activeShift.clock_in, locale)} ·{' '}
              {userMap.get(activeShift.user_id) ?? ''}
            </span>

            {summary && (
              <div
                style={{
                  background: 'var(--paper-canvas)',
                  padding: '12px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--paper-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  fontSize: '0.86rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{t.shifts.openingLabel}</span>
                  <span className="tabular-nums">{formatVnd(summary.openingCashVnd, locale)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>
                    {t.shifts.cashSalesLabel} ({summary.cashOrderCount})
                  </span>
                  <span className="tabular-nums">+{formatVnd(summary.cashSalesVnd, locale)}</span>
                </div>
                {summary.cashInVnd > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--wash-matcha-ink)' }}>
                    <span>{t.shifts.cashInLabel}</span>
                    <span className="tabular-nums">+{formatVnd(summary.cashInVnd, locale)}</span>
                  </div>
                )}
                {summary.cashOutVnd > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--wash-rose-ink)' }}>
                    <span>{t.shifts.cashOutLabel}</span>
                    <span className="tabular-nums">-{formatVnd(summary.cashOutVnd, locale)}</span>
                  </div>
                )}
                <div
                  style={{
                    borderTop: '1px solid var(--paper-border)',
                    paddingTop: '6px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontWeight: 700,
                  }}
                >
                  <span>{t.shifts.expectedCashLabel}</span>
                  <span className="tabular-nums">{formatVnd(summary.expectedCashVnd, locale)}</span>
                </div>
              </div>
            )}

            <label className="field-label">
              <span>{t.shifts.countedCashLabel}</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={1000}
                className="field-input tabular-nums"
                value={countedCash}
                onChange={(e) => setCountedCash(Math.max(0, Math.trunc(Number(e.target.value) || 0)))}
              />
            </label>

            <div
              className={`wash-pill ${liveVariance === 0 ? 'wash-matcha' : 'wash-peach'}`}
              style={{ justifyContent: 'space-between', padding: '10px 14px' }}
            >
              <span>{t.shifts.varianceLabel}</span>
              <strong className="tabular-nums">
                {liveVariance > 0 ? '+' : ''}
                {formatVnd(liveVariance, locale)}
              </strong>
            </div>

            <button
              type="submit"
              className="tap-btn tap-btn-primary"
              style={{ background: 'var(--wash-espresso-ink)', borderColor: 'var(--wash-espresso-ink)' }}
            >
              <StopCircle size={18} />
              <span>{t.shifts.closeShiftBtn}</span>
            </button>
          </form>

          {/* Petty Cash In / Out */}
          <form
            className="paper-card"
            style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }}
            onSubmit={handleAddMovement}
          >
            <h3 style={{ fontSize: '1.08rem' }}>{t.shifts.pettyCashTitle}</h3>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className="tap-btn"
                style={{
                  flex: 1,
                  background: pettyKind === 'cash_out' ? 'var(--wash-rose-bg)' : 'var(--paper-card)',
                  borderColor: pettyKind === 'cash_out' ? 'var(--wash-rose-ink)' : 'var(--paper-border-strong)',
                  fontSize: '0.84rem',
                }}
                onClick={() => setPettyKind('cash_out')}
              >
                {t.shifts.cashOut}
              </button>
              <button
                type="button"
                className="tap-btn"
                style={{
                  flex: 1,
                  background: pettyKind === 'cash_in' ? 'var(--wash-matcha-bg)' : 'var(--paper-card)',
                  borderColor: pettyKind === 'cash_in' ? 'var(--wash-matcha-ink)' : 'var(--paper-border-strong)',
                  fontSize: '0.84rem',
                }}
                onClick={() => setPettyKind('cash_in')}
              >
                {t.shifts.cashIn}
              </button>
            </div>
            <input
              type="number"
              inputMode="numeric"
              min={1000}
              step={1000}
              className="field-input tabular-nums"
              value={pettyAmount}
              onChange={(e) => setPettyAmount(Math.max(0, Math.trunc(Number(e.target.value) || 0)))}
              placeholder={t.shifts.amountPlaceholder}
            />
            <input
              type="text"
              className="field-input"
              value={pettyReason}
              onChange={(e) => setPettyReason(e.target.value)}
              placeholder={t.shifts.pettyReasonPlaceholder}
            />
            <button type="submit" className="tap-btn" disabled={!pettyReason.trim() || pettyAmount <= 0}>
              {t.shifts.addMovementBtn}
            </button>
          </form>
        </div>
      )}

      {/* Manager Bank Review Queue (Unmatched & Amount Mismatch) */}
      {canExport && (
        <div className="paper-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle size={18} color="var(--wash-peach-ink)" />
            <h3 style={{ fontSize: '1.08rem' }}>
              {t.bankReview.title} ({reviewPayments.length + reviewEvents.length})
            </h3>
          </div>

          {reviewPayments.length === 0 && reviewEvents.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
              {t.bankReview.empty}
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {reviewPayments.map((pay) => (
                <div
                  key={pay.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--wash-rose-bg)',
                    border: '1px solid var(--wash-rose-border)',
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <div style={{ fontSize: '0.82rem' }}>
                    <span className="wash-pill wash-rose" style={{ marginRight: '8px', padding: '2px 8px' }}>
                      {pay.status === 'needs_review'
                        ? t.bankReview.statusNeedsReview
                        : t.bankReview.statusPending}
                    </span>
                    <strong className="tabular-nums">{pay.memo_code ?? pay.id.slice(-6)}</strong> ·{' '}
                    <span className="tabular-nums">{formatVnd(pay.amount_vnd, locale)}</span>
                  </div>
                  <button
                    type="button"
                    className="tap-btn tap-btn-primary"
                    style={{ minHeight: '40px', padding: '6px 12px', fontSize: '0.78rem' }}
                    onClick={() => setManualConfirmPayment(pay)}
                  >
                    <ShieldCheck size={15} />
                    <span>{t.bankReview.manualConfirmAction}</span>
                  </button>
                </div>
              ))}

              {reviewEvents.map((ev) => (
                <div
                  key={ev.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--paper-canvas)',
                    border: '1px solid var(--paper-border)',
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    gap: '6px',
                    fontSize: '0.8rem',
                  }}
                >
                  <div>
                    <span
                      className={`wash-pill ${
                        ev.match_status === 'amount_mismatch' ? 'wash-rose' : 'wash-peach'
                      }`}
                      style={{ marginRight: '8px', padding: '2px 8px', fontSize: '0.72rem' }}
                    >
                      {ev.match_status === 'amount_mismatch'
                        ? t.bankReview.statusMismatch
                        : t.bankReview.statusUnmatched}
                    </span>
                    <strong>{ev.memo_raw || '—'}</strong>
                  </div>
                  <span className="tabular-nums" style={{ fontWeight: 700 }}>
                    {formatVnd(ev.amount_vnd, locale)} · {formatStoreDateTime(ev.received_at, locale)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Recent Orders */}
      <div className="paper-card" style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <h3 style={{ fontSize: '1.1rem' }}>{t.shifts.ordersHeading}</h3>
        {recentOrders.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.86rem' }}>{t.shifts.noOrders}</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {recentOrders.map((entry) => {
              const { order, lines } = entry;
              const statusPill =
                order.status === 'paid'
                  ? { cls: 'wash-matcha', label: t.shifts.statusPaid }
                  : order.status === 'void'
                    ? { cls: 'wash-rose', label: t.shifts.statusVoid }
                    : { cls: 'wash-peach', label: t.shifts.statusOpen };

              return (
                <div
                  key={order.id}
                  style={{
                    padding: '12px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--paper-canvas)',
                    border: '1px solid var(--paper-border)',
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', minWidth: '200px', flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span className={`wash-pill ${statusPill.cls}`}>{statusPill.label}</span>
                      <strong style={{ fontSize: '0.9rem' }}>
                        {order.table_id ? (tableMap.get(order.table_id) ?? '') : t.sell.takeaway}
                      </strong>
                      <span style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                        {formatStoreDateTime(order.closed_at ?? order.opened_at, locale)}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                      {lines.map((l) => `${l.qty}× ${l.name_snapshot}`).join(', ')}
                    </div>
                    {order.void_reason && (
                      <div style={{ fontSize: '0.76rem', color: 'var(--wash-rose-ink)' }}>
                        {order.void_reason}
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <strong className="font-display tabular-nums" style={{ fontSize: '1rem' }}>
                      {formatVnd(order.total_vnd, locale)}
                    </strong>
                    {order.status !== 'void' && (
                      <button
                        type="button"
                        className="tap-btn"
                        style={{
                          minHeight: '42px',
                          padding: '6px 12px',
                          fontSize: '0.8rem',
                          color: 'var(--wash-rose-ink)',
                          borderColor: 'var(--wash-rose-border)',
                        }}
                        onClick={() => setVoidTarget(entry)}
                      >
                        <Trash2 size={14} />
                        <span>{t.shifts.voidBtn}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Closed Shifts History */}
      {recentShifts.some((s) => s.clock_out !== null) && (
        <div className="paper-card" style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h3 style={{ fontSize: '1.05rem' }}>{t.shifts.shiftHistoryHeading}</h3>
          {recentShifts
            .filter((s) => s.clock_out !== null)
            .slice(0, 5)
            .map((sh) => {
              const variance = (sh.closing_cash_vnd ?? 0) - (sh.expected_cash_vnd ?? 0);
              return (
                <div
                  key={sh.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--paper-canvas)',
                    border: '1px solid var(--paper-border)',
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    gap: '8px',
                    fontSize: '0.82rem',
                  }}
                >
                  <span>
                    <strong>{userMap.get(sh.user_id) ?? ''}</strong> · {t.shifts.closedLabel}:{' '}
                    {formatStoreDateTime(sh.clock_out!, locale)}
                  </span>
                  <span className="tabular-nums">
                    {formatVnd(sh.closing_cash_vnd ?? 0, locale)} /{' '}
                    {formatVnd(sh.expected_cash_vnd ?? 0, locale)} (Δ{' '}
                    {variance > 0 ? '+' : ''}
                    {formatVnd(variance, locale)})
                  </span>
                </div>
              );
            })}
        </div>
      )}

      {voidTarget && (
        <ManagerPinModal
          mode="void"
          storeId={store.id}
          onClose={() => setVoidTarget(null)}
          onAuthorized={async ({ manager, reason }) => {
            await voidOrder(db, {
              orderId: voidTarget.order.id,
              userId: manager.id,
              reason,
            });
            setVoidTarget(null);
            onChanged(`${t.shifts.statusVoid}: ${reason}`);
          }}
        />
      )}

      {manualConfirmPayment && (
        <ManagerPinModal
          mode="manual_confirm"
          storeId={store.id}
          onClose={() => setManualConfirmPayment(null)}
          onAuthorized={async ({ manager, reason, proofPhotoUri }) => {
            await manualConfirmQrPaymentLocal(db, {
              paymentId: manualConfirmPayment.id,
              storeId: store.id,
              managerId: manager.id,
              reason,
              proofPhotoUri,
            });
            await notifyServerManualConfirm({
              paymentId: manualConfirmPayment.id,
              confirmedBy: manager.id,
              reason,
              proofPhotoUri,
            });
            setManualConfirmPayment(null);
            onChanged(t.cash.qrPaid);
          }}
        />
      )}
        </>
      )}
    </section>
  );
}
