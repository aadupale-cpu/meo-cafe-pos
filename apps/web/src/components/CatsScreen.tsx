import { useState } from 'react';
import { AlertTriangle, Plus, Sparkles } from 'lucide-react';
import {
  formatVnd,
  type Cat,
  type CatShift,
  type CatStatus,
  type CatTierMeta,
  type User,
  type WelfareSettings,
} from '@meo/shared';
import { db } from '../db/database.ts';
import { updateCatStatus } from '../db/repositories/catRepo.ts';
import type { CatWelfareSnapshot } from '../db/repositories/welfareRepo.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
import { assetUrl } from '../utils/assetUrl.ts';
import { CatGachaModal } from './CatGachaModal.tsx';
import { CatProfileModal } from './CatProfileModal.tsx';

interface CatsScreenProps {
  storeId: string;
  user: User;
  snapshots: CatWelfareSnapshot[];
  todayShifts: CatShift[];
  welfareSettings: WelfareSettings;
  tierConfigs: CatTierMeta[];
  onMutated: (message: string) => void;
  onPickCatForSell: (cat: Cat) => void;
}

export function CatsScreen({
  storeId,
  user,
  snapshots,
  todayShifts,
  welfareSettings,
  tierConfigs,
  onMutated,
  onPickCatForSell,
}: CatsScreenProps) {
  const { locale, t } = useI18n();
  const [statusFilter, setStatusFilter] = useState<'all' | CatStatus>('all');
  const [profileTarget, setProfileTarget] = useState<CatWelfareSnapshot | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [showGacha, setShowGacha] = useState(false);

  const canAddCat = user.role === 'owner' || user.role === 'manager';

  const filtered = snapshots.filter(
    (snap) => statusFilter === 'all' || snap.cat.status === statusFilter,
  );

  const handleInstantStatus = async (cat: Cat, nextStatus: CatStatus) => {
    if (cat.status === nextStatus) return;
    await updateCatStatus(db, {
      catId: cat.id,
      newStatus: nextStatus,
      reason: `staff_tap_${nextStatus}`,
      minRestMin: welfareSettings.min_rest_min,
    });
    const label =
      nextStatus === 'on_floor'
        ? t.cats.statusOnFloor
        : nextStatus === 'resting'
          ? t.cats.statusResting
          : t.cats.statusOff;
    onMutated(`${t.welfare.statusUpdated} ${cat.name}: ${label}`);
  };

  const getTierMeta = (tier: Cat['tier']) => tierConfigs.find((tc) => tc.tier === tier);
  const shiftByCat = new Map(todayShifts.map((s) => [s.cat_id, s]));

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Header + Gacha CTA */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
        <div>
          <h2 style={{ fontSize: '1.35rem' }}>{t.cats.title}</h2>
          <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
            {t.cats.subtitle}
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <button
            type="button"
            className="tap-btn tap-btn-primary"
            style={{ background: 'var(--wash-lavender-ink)', borderColor: 'var(--wash-lavender-ink)' }}
            onClick={() => setShowGacha(true)}
          >
            <Sparkles size={18} />
            <span>{t.cats.gachaBtn}</span>
          </button>

          {canAddCat && (
            <button type="button" className="tap-btn" onClick={() => setCreatingNew(true)}>
              <Plus size={18} />
              <span>{t.cats.addCat}</span>
            </button>
          )}
        </div>
      </div>

      {/* Status filter strip */}
      <div className="category-strip" role="tablist">
        {(['all', 'on_floor', 'resting', 'off'] as const).map((st) => {
          const count =
            st === 'all'
              ? snapshots.length
              : snapshots.filter((s) => s.cat.status === st).length;
          const label =
            st === 'all'
              ? t.cats.filterAll
              : st === 'on_floor'
                ? t.cats.statusOnFloor
                : st === 'resting'
                  ? t.cats.statusResting
                  : t.cats.statusOff;
          return (
            <button
              key={st}
              type="button"
              role="tab"
              aria-selected={statusFilter === st}
              className="cat-tab"
              onClick={() => setStatusFilter(st)}
            >
              {label} ({count})
            </button>
          );
        })}
      </div>

      {/* Cat Roster Grid */}
      <div className="roster-grid">
        {filtered.map((snap) => {
          const { cat } = snap;
          const tierMeta = getTierMeta(cat.tier);
          const hasUrgent = snap.alerts.some((a) => a.severity === 'urgent');
          const hasWarn = snap.alerts.length > 0;
          const shift = shiftByCat.get(cat.id);

          return (
            <article key={cat.id} className="paper-card roster-card">
              <div
                className="roster-head"
                role="button"
                tabIndex={0}
                onClick={() => setProfileTarget(snap)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setProfileTarget(snap);
                  }
                }}
              >
                <div className="roster-avatar">
                  <img
                    src={assetUrl(cat.photo_uri)}
                    alt={cat.name}
                    className="watercolor-art"
                  />
                </div>

                <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                    <strong className="font-display" style={{ fontSize: '1.12rem' }}>
                      {cat.name}
                    </strong>
                    {hasWarn && (
                      <AlertTriangle
                        size={16}
                        color={hasUrgent ? 'var(--wash-rose-ink)' : 'var(--wash-peach-ink)'}
                      />
                    )}
                  </div>
                  <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                    {cat.breed}
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                    {tierMeta && (
                      <span className="wash-pill wash-peach" style={{ padding: '2px 8px', fontSize: '0.72rem' }}>
                        {locale === 'vi' ? tierMeta.label_vi : tierMeta.label_en}
                        {tierMeta.surcharge_vnd > 0
                          ? ` +${formatVnd(tierMeta.surcharge_vnd, locale)}`
                          : ''}
                      </span>
                    )}
                    {cat.tags.slice(0, 2).map((tag) => (
                      <span
                        key={tag}
                        className="wash-pill wash-espresso"
                        style={{ padding: '2px 8px', fontSize: '0.7rem' }}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Mini Floor-Time & Shift Summary */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: '0.78rem',
                  color: 'var(--ink-secondary)',
                  background: 'var(--paper-canvas)',
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--paper-border)',
                }}
              >
                <span className="tabular-nums">
                  {t.cats.dailyShort}: <strong>{snap.dailyFloorMin}</strong> /{' '}
                  {welfareSettings.max_floor_min_per_day} {t.welfare.minUnit}
                </span>
                {cat.status === 'resting' && snap.restRemainingMin > 0 ? (
                  <span className="tabular-nums" style={{ color: 'var(--wash-lavender-ink)', fontWeight: 600 }}>
                    {t.welfare.restEndsIn} {snap.restRemainingMin}m
                  </span>
                ) : shift ? (
                  <span className="tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                    {shift.start_time}–{shift.end_time}
                  </span>
                ) : null}
              </div>

              {/* Instant One-Tap Status Pills (No confirmation dialog — welfare first!) */}
              <div className="status-switch-row" role="group" aria-label={cat.name}>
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

      {/* Cat Profile / Edit Modal */}
      {(profileTarget || creatingNew) && (
        <CatProfileModal
          storeId={storeId}
          user={user}
          snapshot={creatingNew ? null : profileTarget}
          todayShift={
            profileTarget ? (shiftByCat.get(profileTarget.cat.id) ?? null) : null
          }
          tierConfigs={tierConfigs}
          onClose={() => {
            setProfileTarget(null);
            setCreatingNew(false);
          }}
          onSaved={(msg) => {
            setProfileTarget(null);
            setCreatingNew(false);
            onMutated(msg);
          }}
          onPickCatForSell={(cat) => {
            setProfileTarget(null);
            onPickCatForSell(cat);
          }}
        />
      )}

      {/* Mystery Cat Gacha Modal */}
      {showGacha && (
        <CatGachaModal
          snapshots={snapshots}
          tierConfigs={tierConfigs}
          onClose={() => setShowGacha(false)}
          onSelectCat={(cat) => {
            setShowGacha(false);
            onPickCatForSell(cat);
          }}
        />
      )}
    </section>
  );
}
