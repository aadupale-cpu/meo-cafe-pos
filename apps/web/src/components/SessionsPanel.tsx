import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Gift,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import {
  computeSessionElapsedSec,
  formatDurationClock,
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
import { recordCashPayment } from '../db/repositories/orderRepo.ts';
import {
  addTreatToSession,
  computeOvertimeChargeVnd,
  endCompanionSession,
  pauseCompanionSession,
  resumeCompanionSession,
  swapSessionCat,
  type SessionWithDetails,
} from '../db/repositories/sessionRepo.ts';
import type { CatWelfareSnapshot } from '../db/repositories/welfareRepo.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
import { assetUrl } from '../utils/assetUrl.ts';
import { CashPaymentModal } from './CashPaymentModal.tsx';

interface SessionsPanelProps {
  store: Store;
  user: User;
  activeShift: Shift | null;
  tables: DiningTable[];
  treats: MenuItem[];
  sessions: SessionWithDetails[];
  catSnapshots: CatWelfareSnapshot[];
  tierConfigs: CatTierMeta[];
  welfareSettings: WelfareSettings;
  onOpenNewSession: () => void;
  onMutated: (message: string) => Promise<void> | void;
}

export function SessionsPanel({
  store,
  user,
  activeShift,
  tables,
  treats,
  sessions,
  catSnapshots,
  welfareSettings,
  onOpenNewSession,
  onMutated,
}: SessionsPanelProps) {
  const { locale, t } = useI18n();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [swapTarget, setSwapTarget] = useState<SessionWithDetails | null>(null);
  const [payingSession, setPayingSession] = useState<SessionWithDetails | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Live 1s visual tick (always derived from timestamps — never persisted counter)
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const tableMap = new Map(tables.map((tb) => [tb.id, tb.label]));
  const eligibleCats = catSnapshots.filter((s) => s.isEligibleForAssignment);
  const defaultTreat = treats[0] ?? null;

  const activeSessions = sessions.filter((s) => s.session.status !== 'ended');
  const endedUnpaidOrRecent = sessions.filter((s) => s.session.status === 'ended').slice(0, 8);

  const handlePauseResume = async (entry: SessionWithDetails) => {
    setErrorMsg(null);
    if (entry.session.status === 'active') {
      await pauseCompanionSession(db, {
        sessionId: entry.session.id,
        storeId: store.id,
        userId: user.id,
      });
    } else if (entry.session.status === 'paused') {
      await resumeCompanionSession(db, {
        sessionId: entry.session.id,
        storeId: store.id,
        userId: user.id,
      });
    }
    await onMutated(
      entry.session.status === 'active' ? t.sessions.statusPaused : t.sessions.statusActive,
    );
  };

  const handleAddTreat = async (entry: SessionWithDetails) => {
    if (!defaultTreat) return;
    setErrorMsg(null);
    try {
      await addTreatToSession(db, {
        sessionId: entry.session.id,
        storeId: store.id,
        treatItem: defaultTreat,
        qty: 1,
        userId: user.id,
        locale,
      });
      await onMutated(t.sessions.treatAddedToast);
    } catch {
      setErrorMsg(t.sessions.treatLimitErr);
    }
  };

  const handleEndSession = async (entry: SessionWithDetails) => {
    setErrorMsg(null);
    const { overtimeVnd } = await endCompanionSession(db, {
      sessionId: entry.session.id,
      storeId: store.id,
      userId: user.id,
      locale,
    });
    const note =
      overtimeVnd > 0
        ? ` · ${t.sessions.overtimeBadge}: +${formatVnd(overtimeVnd, locale)}`
        : '';
    await onMutated(`${t.sessions.endedToast}${note}`);
  };

  const handleSwapCat = async (newCatId: string) => {
    if (!swapTarget) return;
    setErrorMsg(null);
    try {
      await swapSessionCat(db, {
        sessionId: swapTarget.session.id,
        storeId: store.id,
        newCatId,
        userId: user.id,
      });
      setSwapTarget(null);
      await onMutated(t.sessions.swappedToast);
    } catch {
      setErrorMsg(t.sessions.catBlockedErr);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
        <h3 style={{ fontSize: '1.15rem' }}>
          {t.sessions.activeTitle} ({activeSessions.length})
        </h3>
        <button type="button" className="tap-btn tap-btn-primary" onClick={onOpenNewSession}>
          <Plus size={18} />
          <span>{t.sessions.startNewBtn}</span>
        </button>
      </div>

      {errorMsg && (
        <div className="wash-pill wash-rose" role="alert">
          <AlertTriangle size={15} />
          <span>{errorMsg}</span>
        </div>
      )}

      {activeSessions.length === 0 ? (
        <div
          className="paper-card"
          style={{
            padding: '24px 16px',
            textAlign: 'center',
            color: 'var(--ink-secondary)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <img
            src={assetUrl('/art/gacha-capsule-cat.jpg')}
            alt="Sessions"
            className="watercolor-art"
            style={{ width: '96px', height: '96px', borderRadius: 'var(--radius-md)' }}
          />
          <p style={{ margin: 0, fontSize: '0.88rem' }}>{t.sessions.emptyActive}</p>
        </div>
      ) : (
        <div className="welfare-grid">
          {activeSessions.map((entry) => {
            const { session, order, lines, currentCat, overtimeRule } = entry;
            const elapsedSec = computeSessionElapsedSec({
              startedAt: session.started_at,
              endedAt: session.ended_at,
              pausedAt: session.paused_at,
              pausedTotalSec: session.paused_total_sec,
              nowMs,
            });
            const allowedSec = session.duration_min * 60;
            const remainingSec = allowedSec - elapsedSec;
            const isWarn5Min = remainingSec > 0 && remainingSec <= 5 * 60;
            const isOvertime = remainingSec <= 0;
            const pct = Math.min(100, Math.round((elapsedSec / Math.max(1, allowedSec)) * 100));
            const liveOvertime = computeOvertimeChargeVnd({
              elapsedSec,
              durationMin: session.duration_min,
              rule: overtimeRule,
            });
            const barClass = isOvertime ? 'urgent' : isWarn5Min ? 'warn' : 'safe';
            const tableName = session.table_id
              ? (tableMap.get(session.table_id) ?? '')
              : t.sell.takeaway;

            return (
              <article
                key={session.id}
                className="paper-card"
                style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}
              >
                {/* Header: Table + Cat + Status */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <div className="roster-avatar" style={{ width: '54px', height: '54px' }}>
                      <img
                        src={assetUrl(currentCat?.photo_uri)}
                        alt={currentCat?.name ?? t.sessions.anyCat}
                        className="watercolor-art"
                      />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <strong className="font-display" style={{ fontSize: '1.05rem', display: 'block' }}>
                        {currentCat?.name ?? t.sessions.anyCat}
                      </strong>
                      <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                        {tableName}
                      </span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
                    <span
                      className={`wash-pill ${
                        session.status === 'paused'
                          ? 'wash-lavender'
                          : isOvertime
                            ? 'wash-rose'
                            : isWarn5Min
                              ? 'wash-peach'
                              : 'wash-matcha'
                      }`}
                    >
                      {session.status === 'paused'
                        ? t.sessions.statusPaused
                        : isOvertime
                          ? t.sessions.overtimeBadge
                          : t.sessions.statusActive}
                    </span>
                    {session.was_gacha && (
                      <span className="wash-pill wash-lavender" style={{ padding: '2px 8px', fontSize: '0.68rem' }}>
                        <Sparkles size={11} /> Gacha
                      </span>
                    )}
                  </div>
                </div>

                {/* S6 Timestamp-Derived Clock & Progress Bar */}
                <div
                  style={{
                    padding: '12px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--paper-canvas)',
                    border: '1px solid var(--paper-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    textAlign: 'center',
                  }}
                >
                  <div className="font-display tabular-nums" style={{ fontSize: '1.75rem', fontWeight: 700 }}>
                    {formatDurationClock(elapsedSec)}{' '}
                    <span style={{ fontSize: '0.9rem', color: 'var(--ink-muted)', fontWeight: 500 }}>
                      / {session.duration_min}:00
                    </span>
                  </div>
                  <div className="welfare-bar-track">
                    <div className={`welfare-bar-fill ${barClass}`} style={{ width: `${pct}%` }} />
                  </div>
                  {isWarn5Min && (
                    <span className="wash-pill wash-peach" style={{ alignSelf: 'center', fontSize: '0.76rem' }}>
                      <AlertTriangle size={13} /> {t.sessions.warn5Min}
                    </span>
                  )}
                  {isOvertime && liveOvertime.feeVnd > 0 && (
                    <span className="wash-pill wash-rose tabular-nums" style={{ alignSelf: 'center', fontSize: '0.78rem' }}>
                      {t.sessions.overtimeBadge} +{liveOvertime.overtimeMin}m · +{formatVnd(liveOvertime.feeVnd, locale)}
                    </span>
                  )}
                </div>

                {/* Controls: Pause/Resume, Swap Cat, Add Treat, End */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <button
                    type="button"
                    className="tap-btn"
                    style={{ minHeight: '44px', fontSize: '0.78rem', padding: '6px 10px' }}
                    onClick={() => void handlePauseResume(entry)}
                  >
                    {session.status === 'active' ? <Pause size={15} /> : <Play size={15} />}
                    <span>{session.status === 'active' ? t.sessions.pauseBtn : t.sessions.resumeBtn}</span>
                  </button>
                  <button
                    type="button"
                    className="tap-btn"
                    style={{ minHeight: '44px', fontSize: '0.78rem', padding: '6px 10px' }}
                    onClick={() => setSwapTarget(entry)}
                  >
                    <RefreshCw size={15} />
                    <span>{t.sessions.swapBtn}</span>
                  </button>
                  <button
                    type="button"
                    className="tap-btn"
                    style={{ minHeight: '44px', fontSize: '0.78rem', padding: '6px 10px' }}
                    disabled={
                      !defaultTreat || session.treats_used >= welfareSettings.max_treats_per_session
                    }
                    onClick={() => void handleAddTreat(entry)}
                  >
                    <Gift size={15} />
                    <span>
                      {t.sessions.addTreatBtn} ({session.treats_used}/{welfareSettings.max_treats_per_session})
                    </span>
                  </button>
                  <button
                    type="button"
                    className="tap-btn"
                    style={{
                      minHeight: '44px',
                      fontSize: '0.78rem',
                      padding: '6px 10px',
                      color: 'var(--wash-rose-ink)',
                      borderColor: 'var(--wash-rose-border)',
                    }}
                    onClick={() => void handleEndSession(entry)}
                  >
                    <Square size={14} />
                    <span>{t.sessions.endBtn}</span>
                  </button>
                </div>

                {/* Running Session Ticket Lines */}
                <div style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)', borderTop: '1px solid var(--paper-border)', paddingTop: '8px' }}>
                  {lines.map((l) => (
                    <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                      <span>
                        {l.qty}× {l.name_snapshot}
                      </span>
                      <span className="tabular-nums">{formatVnd(l.unit_price_snapshot_vnd * l.qty, locale)}</span>
                    </div>
                  ))}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontWeight: 700,
                      fontSize: '0.95rem',
                      color: 'var(--ink-primary)',
                      marginTop: '6px',
                    }}
                  >
                    <span>{t.sell.total}</span>
                    <span className="tabular-nums">{formatVnd(order.total_vnd, locale)}</span>
                  </div>
                </div>

                {order.status === 'open' && (
                  <button
                    type="button"
                    className="tap-btn tap-btn-primary"
                    onClick={() => setPayingSession(entry)}
                  >
                    <Banknote size={18} />
                    <span>
                      {t.sessions.payBtn} · {formatVnd(order.total_vnd, locale)}
                    </span>
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Ended Sessions (Ready for Checkout or Already Paid) */}
      {endedUnpaidOrRecent.length > 0 && (
        <div className="paper-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h3 style={{ fontSize: '1.05rem' }}>{t.sessions.endedTitle}</h3>
          {endedUnpaidOrRecent.map((entry) => {
            const { session, order, currentCat } = entry;
            return (
              <div
                key={session.id}
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--paper-canvas)',
                  border: '1px solid var(--paper-border)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <div style={{ fontSize: '0.84rem' }}>
                  <strong>{currentCat?.name ?? t.sessions.anyCat}</strong> ·{' '}
                  {session.table_id ? (tableMap.get(session.table_id) ?? '') : t.sell.takeaway} ·{' '}
                  <span className="tabular-nums">{formatVnd(order.total_vnd, locale)}</span>
                </div>
                {order.status === 'open' ? (
                  <button
                    type="button"
                    className="tap-btn tap-btn-primary"
                    style={{ minHeight: '40px', padding: '6px 14px', fontSize: '0.8rem' }}
                    onClick={() => setPayingSession(entry)}
                  >
                    <Banknote size={15} />
                    <span>{t.sessions.payBtn}</span>
                  </button>
                ) : (
                  <span className={`wash-pill ${order.status === 'paid' ? 'wash-matcha' : 'wash-rose'}`}>
                    {order.status === 'paid' ? t.shifts.statusPaid : t.shifts.statusVoid}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Swap Cat Modal (Welfare-Checked) */}
      {swapTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-sheet">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: '1.15rem' }}>{t.sessions.swapTitle}</h3>
              <button type="button" className="qty-btn" onClick={() => setSwapTarget(null)}>
                <X size={18} />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
              {t.sessions.swapSubtitle}
            </p>
            {eligibleCats.filter((s) => s.cat.id !== swapTarget.session.cat_id).length === 0 ? (
              <div className="wash-pill wash-peach">{t.sessions.noEligibleSwap}</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {eligibleCats
                  .filter((s) => s.cat.id !== swapTarget.session.cat_id)
                  .map((snap) => (
                    <button
                      key={snap.cat.id}
                      type="button"
                      className="paper-card"
                      style={{
                        padding: '10px 12px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                      onClick={() => void handleSwapCat(snap.cat.id)}
                    >
                      <img
                        src={assetUrl(snap.cat.photo_uri)}
                        alt={snap.cat.name}
                        className="watercolor-art"
                        style={{ width: '48px', height: '48px', borderRadius: '50%' }}
                      />
                      <div>
                        <strong className="font-display">{snap.cat.name}</strong>
                        <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                          {snap.cat.breed} · {snap.dailyFloorMin}/{welfareSettings.max_floor_min_per_day}m
                        </div>
                      </div>
                    </button>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pay Session Order via Unified Cash + VietQR Modal (Phase 1C flow!) */}
      {payingSession && (
        <CashPaymentModal
          store={store}
          totalVnd={payingSession.order.total_vnd}
          tableLabel={
            payingSession.session.table_id
              ? (tableMap.get(payingSession.session.table_id) ?? t.sell.takeaway)
              : t.sell.takeaway
          }
          shiftId={activeShift?.id ?? null}
          onEnsureOpenOrder={async () => payingSession.order.id}
          onClose={() => setPayingSession(null)}
          onConfirmCash={async (tenderedVnd) => {
            if (payingSession.session.status !== 'ended') {
              await endCompanionSession(db, {
                sessionId: payingSession.session.id,
                storeId: store.id,
                userId: user.id,
                locale,
              });
            }
            const { payment } = await recordCashPayment(db, {
              orderId: payingSession.order.id,
              shiftId: activeShift?.id ?? null,
              userId: user.id,
              tenderedVnd,
            });
            setPayingSession(null);
            const changeMsg =
              (payment.change_vnd ?? 0) > 0
                ? ` · ${t.sell.changeDueLabel}: ${formatVnd(payment.change_vnd ?? 0, locale)}`
                : '';
            await onMutated(`${t.sell.paidSuccess}${changeMsg}`);
          }}
          onQrPaymentConfirmed={async (msg) => {
            if (payingSession.session.status !== 'ended') {
              await endCompanionSession(db, {
                sessionId: payingSession.session.id,
                storeId: store.id,
                userId: user.id,
                locale,
              });
            }
            setPayingSession(null);
            await onMutated(msg);
          }}
        />
      )}
    </div>
  );
}
