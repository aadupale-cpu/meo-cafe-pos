import { useState } from 'react';
import { AlertTriangle, CheckCircle2, HeartPulse, Save, ShieldCheck } from 'lucide-react';
import type {
  Cat,
  CatShift,
  CatStatus,
  CatTierMeta,
  OvertimeRule,
  User,
  WelfareSettings,
} from '@meo/shared';
import { db } from '../db/database.ts';
import { updateCatStatus } from '../db/repositories/catRepo.ts';
import { saveOvertimeRule } from '../db/repositories/sessionRepo.ts';
import {
  saveCatTierConfigs,
  saveWelfareSettings,
  type CatWelfareSnapshot,
  type WelfareAlert,
} from '../db/repositories/welfareRepo.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
import { assetUrl } from '../utils/assetUrl.ts';

interface WelfareScreenProps {
  storeId: string;
  user: User;
  snapshots: CatWelfareSnapshot[];
  todayShifts: CatShift[];
  welfareSettings: WelfareSettings;
  tierConfigs: CatTierMeta[];
  overtimeRule: OvertimeRule;
  onMutated: (message: string) => void;
}

export function WelfareScreen({
  storeId,
  user,
  snapshots,
  todayShifts,
  welfareSettings,
  tierConfigs,
  overtimeRule,
  onMutated,
}: WelfareScreenProps) {
  const { locale, t } = useI18n();
  const canEditSettings = user.role === 'manager' || user.role === 'owner';

  const [draftSettings, setDraftSettings] = useState<WelfareSettings>(welfareSettings);
  const [draftTiers, setDraftTiers] = useState<CatTierMeta[]>(tierConfigs);
  const [draftOvertime, setDraftOvertime] = useState<OvertimeRule>(overtimeRule);

  const allAlerts: WelfareAlert[] = snapshots.flatMap((s) => s.alerts);
  const shiftByCat = new Map(todayShifts.map((s) => [s.cat_id, s]));

  const formatAlertText = (alert: WelfareAlert): string => {
    switch (alert.kind) {
      case 'session_limit_reached':
        return `${alert.catName}: ${t.welfare.alertSessionLimit}`;
      case 'daily_limit_reached':
        return `${alert.catName}: ${t.welfare.alertDailyLimit}`;
      case 'rest_due_soon':
        return `${alert.catName}: ${t.welfare.alertRestSoon} ${alert.detailMinutes ?? 0} ${t.welfare.minUnit}`;
      case 'health_due':
        return `${alert.catName}: ${t.welfare.alertHealthDue} ${alert.dueOn ?? ''}${alert.note ? ` (${alert.note})` : ''}`;
    }
  };

  const handleInstantStatus = async (cat: Cat, nextStatus: CatStatus) => {
    if (cat.status === nextStatus) return;
    await updateCatStatus(db, {
      catId: cat.id,
      newStatus: nextStatus,
      reason: `welfare_screen_${nextStatus}`,
      minRestMin: welfareSettings.min_rest_min,
    });
    onMutated(`${t.welfare.statusUpdated} ${cat.name}`);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditSettings) return;
    await saveWelfareSettings(db, storeId, draftSettings);
    await saveCatTierConfigs(db, storeId, draftTiers);
    await saveOvertimeRule(db, storeId, draftOvertime);
    onMutated(t.welfare.savedToast);
  };

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div>
        <h2 style={{ fontSize: '1.35rem' }}>{t.welfare.title}</h2>
        <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
          {t.welfare.subtitle}
        </p>
      </div>

      {/* Live Alert Banner (S7) */}
      <div
        className="paper-card"
        style={{
          padding: '16px',
          background:
            allAlerts.length === 0
              ? 'var(--wash-matcha-bg)'
              : allAlerts.some((a) => a.severity === 'urgent')
                ? 'var(--wash-rose-bg)'
                : 'var(--wash-peach-bg)',
          borderColor:
            allAlerts.length === 0
              ? 'var(--wash-matcha-border)'
              : allAlerts.some((a) => a.severity === 'urgent')
                ? 'var(--wash-rose-border)'
                : 'var(--wash-peach-border)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700 }}>
          {allAlerts.length === 0 ? (
            <CheckCircle2 size={19} color="var(--wash-matcha-ink)" />
          ) : (
            <AlertTriangle size={19} color="var(--wash-rose-ink)" />
          )}
          <span>
            {t.welfare.alertsTitle} ({allAlerts.length})
          </span>
        </div>

        {allAlerts.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--wash-matcha-ink)' }}>
            {t.welfare.allGood}
          </p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.86rem' }}>
            {allAlerts.map((alert, idx) => (
              <li
                key={`${alert.catId}-${alert.kind}-${idx}`}
                style={{
                  color: alert.severity === 'urgent' ? 'var(--wash-rose-ink)' : 'var(--wash-peach-ink)',
                  fontWeight: alert.severity === 'urgent' ? 700 : 600,
                }}
              >
                {formatAlertText(alert)}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Per-Cat S7 Welfare Cards */}
      <div className="welfare-grid">
        {snapshots.map((snap) => {
          const { cat } = snap;
          const sessionPct = Math.min(
            100,
            Math.round((snap.currentStintMin / Math.max(1, welfareSettings.max_floor_min_per_session)) * 100),
          );
          const dailyPct = Math.min(
            100,
            Math.round((snap.dailyFloorMin / Math.max(1, welfareSettings.max_floor_min_per_day)) * 100),
          );
          const sessionBarLevel =
            snap.currentStintMin >= welfareSettings.max_floor_min_per_session
              ? 'urgent'
              : welfareSettings.max_floor_min_per_session - snap.currentStintMin <=
                  welfareSettings.warn_before_min
                ? 'warn'
                : 'safe';
          const dailyBarLevel =
            snap.dailyFloorMin >= welfareSettings.max_floor_min_per_day
              ? 'urgent'
              : welfareSettings.max_floor_min_per_day - snap.dailyFloorMin <=
                  welfareSettings.warn_before_min
                ? 'warn'
                : 'safe';

          return (
            <article
              key={cat.id}
              className="paper-card"
              style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div className="roster-avatar" style={{ width: '50px', height: '50px' }}>
                    <img
                      src={assetUrl(cat.photo_uri)}
                      alt={cat.name}
                      className="watercolor-art"
                    />
                  </div>
                  <div>
                    <strong className="font-display" style={{ fontSize: '1.05rem' }}>
                      {cat.name}
                    </strong>
                    <div style={{ fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
                      {snap.isEligibleForAssignment ? t.cats.eligibleBadge : t.cats.blockedBadge}
                    </div>
                  </div>
                </div>
                <span
                  className={`wash-pill ${
                    cat.status === 'on_floor'
                      ? 'wash-matcha'
                      : cat.status === 'resting'
                        ? 'wash-lavender'
                        : 'wash-rose'
                  }`}
                >
                  {cat.status === 'on_floor'
                    ? t.cats.statusOnFloor
                    : cat.status === 'resting'
                      ? t.cats.statusResting
                      : t.cats.statusOff}
                </span>
              </div>

              {/* Current Floor Stint Bar */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                  <span>{t.welfare.sessionFloor}</span>
                  <strong className="tabular-nums">
                    {snap.currentStintMin} / {welfareSettings.max_floor_min_per_session}{' '}
                    {t.welfare.minUnit}
                  </strong>
                </div>
                <div className="welfare-bar-track">
                  <div
                    className={`welfare-bar-fill ${sessionBarLevel}`}
                    style={{ width: `${sessionPct}%` }}
                  />
                </div>
              </div>

              {/* Daily Floor Minutes Bar */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                  <span>{t.welfare.dailyFloor}</span>
                  <strong className="tabular-nums">
                    {snap.dailyFloorMin} / {welfareSettings.max_floor_min_per_day}{' '}
                    {t.welfare.minUnit}
                  </strong>
                </div>
                <div className="welfare-bar-track">
                  <div
                    className={`welfare-bar-fill ${dailyBarLevel}`}
                    style={{ width: `${dailyPct}%` }}
                  />
                </div>
              </div>

              {/* Rest Timer & Vaccine Due */}
              <div
                style={{
                  background: 'var(--paper-canvas)',
                  padding: '10px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--paper-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '5px',
                  fontSize: '0.8rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--ink-secondary)' }}>{t.welfare.nextRest}</span>
                  <strong className="tabular-nums">
                    {cat.status === 'resting'
                      ? snap.restRemainingMin > 0
                        ? `${t.welfare.restEndsIn} ${snap.restRemainingMin} ${t.welfare.minUnit}`
                        : t.welfare.restDone
                      : snap.nextRestInMin !== null
                        ? `${snap.nextRestInMin} ${t.welfare.minUnit}`
                        : '—'}
                  </strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                  <span style={{ color: 'var(--ink-secondary)' }}>{t.welfare.vaccineDue}</span>
                  <strong
                    className="tabular-nums"
                    style={{
                      color:
                        snap.upcomingHealthRecords.length > 0
                          ? 'var(--wash-rose-ink)'
                          : 'var(--ink-primary)',
                    }}
                  >
                    {snap.nextVaccineDue?.due_on ?? t.welfare.noDueDate}
                  </strong>
                </div>
              </div>

              {/* Instant One-Tap Status Override */}
              <div className="status-switch-row">
                <button
                  type="button"
                  className={`status-quick-btn ${cat.status === 'on_floor' ? 'active-on_floor' : ''}`}
                  onClick={() => void handleInstantStatus(cat, 'on_floor')}
                >
                  {t.cats.quickOnFloor}
                </button>
                <button
                  type="button"
                  className={`status-quick-btn ${cat.status === 'resting' ? 'active-resting' : ''}`}
                  onClick={() => void handleInstantStatus(cat, 'resting')}
                >
                  {t.cats.quickRest}
                </button>
                <button
                  type="button"
                  className={`status-quick-btn ${cat.status === 'off' ? 'active-off' : ''}`}
                  onClick={() => void handleInstantStatus(cat, 'off')}
                >
                  {t.cats.quickOff}
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {/* Today's Cat Shift Overview */}
      {todayShifts.length > 0 && (
        <div className="paper-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <HeartPulse size={18} color="var(--wash-matcha-ink)" />
            <h3 style={{ fontSize: '1.05rem' }}>{t.welfare.shiftPlannerTitle}</h3>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {snapshots.map((s) => {
              const sh = shiftByCat.get(s.cat.id);
              if (!sh) return null;
              return (
                <span key={s.cat.id} className="wash-pill wash-espresso tabular-nums">
                  {s.cat.name}: {sh.start_time}–{sh.end_time}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Manager / Owner Editable Welfare Settings & Cat Tier Pricing */}
      {canEditSettings && (
        <form
          className="paper-card"
          style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}
          onSubmit={handleSaveSettings}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ShieldCheck size={20} color="var(--wash-matcha-ink)" />
            <h3 style={{ fontSize: '1.08rem' }}>{t.welfare.settingsTitle}</h3>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: '10px' }}>
            <label className="field-label">
              <span>{t.welfare.maxSessionMin}</span>
              <input
                type="number"
                min={10}
                className="field-input tabular-nums"
                value={draftSettings.max_floor_min_per_session}
                onChange={(e) =>
                  setDraftSettings({
                    ...draftSettings,
                    max_floor_min_per_session: Math.max(10, Number(e.target.value) || 60),
                  })
                }
              />
            </label>
            <label className="field-label">
              <span>{t.welfare.minRestMin}</span>
              <input
                type="number"
                min={5}
                className="field-input tabular-nums"
                value={draftSettings.min_rest_min}
                onChange={(e) =>
                  setDraftSettings({
                    ...draftSettings,
                    min_rest_min: Math.max(5, Number(e.target.value) || 30),
                  })
                }
              />
            </label>
            <label className="field-label">
              <span>{t.welfare.maxDailyMin}</span>
              <input
                type="number"
                min={30}
                className="field-input tabular-nums"
                value={draftSettings.max_floor_min_per_day}
                onChange={(e) =>
                  setDraftSettings({
                    ...draftSettings,
                    max_floor_min_per_day: Math.max(30, Number(e.target.value) || 240),
                  })
                }
              />
            </label>
            <label className="field-label">
              <span>{t.welfare.warnBeforeMin}</span>
              <input
                type="number"
                min={1}
                className="field-input tabular-nums"
                value={draftSettings.warn_before_min}
                onChange={(e) =>
                  setDraftSettings({
                    ...draftSettings,
                    warn_before_min: Math.max(1, Number(e.target.value) || 10),
                  })
                }
              />
            </label>
            <label className="field-label">
              <span>{t.welfare.healthWarnDays}</span>
              <input
                type="number"
                min={1}
                className="field-input tabular-nums"
                value={draftSettings.health_due_warning_days}
                onChange={(e) =>
                  setDraftSettings({
                    ...draftSettings,
                    health_due_warning_days: Math.max(1, Number(e.target.value) || 14),
                  })
                }
              />
            </label>
            <label className="field-label">
              <span>{t.welfare.maxTreatsSession}</span>
              <input
                type="number"
                min={0}
                className="field-input tabular-nums"
                value={draftSettings.max_treats_per_session}
                onChange={(e) =>
                  setDraftSettings({
                    ...draftSettings,
                    max_treats_per_session: Math.max(0, Number(e.target.value) || 2),
                  })
                }
              />
            </label>
          </div>

          <strong style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
            {t.welfare.tierConfigTitle}
          </strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '10px' }}>
            {draftTiers.map((tierMeta, idx) => (
              <div
                key={tierMeta.tier}
                style={{
                  padding: '10px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--paper-canvas)',
                  border: '1px solid var(--paper-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <span className="wash-pill wash-peach" style={{ alignSelf: 'flex-start' }}>
                  {tierMeta.tier.toUpperCase()}
                </span>
                <input
                  type="text"
                  className="field-input"
                  value={locale === 'vi' ? tierMeta.label_vi : tierMeta.label_en}
                  onChange={(e) => {
                    const next = [...draftTiers];
                    next[idx] =
                      locale === 'vi'
                        ? { ...tierMeta, label_vi: e.target.value }
                        : { ...tierMeta, label_en: e.target.value };
                    setDraftTiers(next);
                  }}
                />
                <input
                  type="number"
                  min={0}
                  step={5000}
                  className="field-input tabular-nums"
                  value={tierMeta.surcharge_vnd}
                  onChange={(e) => {
                    const next = [...draftTiers];
                    next[idx] = {
                      ...tierMeta,
                      surcharge_vnd: Math.max(0, Math.trunc(Number(e.target.value) || 0)),
                    };
                    setDraftTiers(next);
                  }}
                />
              </div>
            ))}
          </div>

          <strong style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
            {t.welfare.overtimeTitle}
          </strong>
          <div className="form-row-3">
            <label className="field-label">
              <span>{t.welfare.overtimeMode}</span>
              <select
                className="field-select"
                value={draftOvertime.mode}
                onChange={(e) =>
                  setDraftOvertime({
                    ...draftOvertime,
                    mode: e.target.value as OvertimeRule['mode'],
                  })
                }
              >
                <option value="per_block">{t.welfare.overtimePerBlock}</option>
                <option value="flat">{t.welfare.overtimeFlat}</option>
              </select>
            </label>
            {draftOvertime.mode === 'per_block' && (
              <label className="field-label">
                <span>{t.welfare.overtimeBlockMin}</span>
                <input
                  type="number"
                  min={1}
                  className="field-input tabular-nums"
                  value={draftOvertime.block_min}
                  onChange={(e) =>
                    setDraftOvertime({
                      ...draftOvertime,
                      block_min: Math.max(1, Number(e.target.value) || 15),
                    })
                  }
                />
              </label>
            )}
            <label className="field-label">
              <span>{t.welfare.overtimeFeeVnd}</span>
              <input
                type="number"
                min={0}
                step={5000}
                className="field-input tabular-nums"
                value={draftOvertime.fee_vnd}
                onChange={(e) =>
                  setDraftOvertime({
                    ...draftOvertime,
                    fee_vnd: Math.max(0, Math.trunc(Number(e.target.value) || 0)),
                  })
                }
              />
            </label>
          </div>

          <button type="submit" className="tap-btn tap-btn-primary" style={{ alignSelf: 'flex-start' }}>
            <Save size={17} />
            <span>{t.welfare.saveWelfare}</span>
          </button>
        </form>
      )}
    </section>
  );
}
