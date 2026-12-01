import { useState } from 'react';
import { Minus, Play, Plus, Sparkles, X } from 'lucide-react';
import {
  formatVnd,
  type Cat,
  type CatTierMeta,
  type DiningTable,
  type MenuItem,
  type Shift,
  type Store,
  type User,
  type WelfareSettings,
} from '@meo/shared';
import { db } from '../db/database.ts';
import type { CustomerSummary } from '../db/repositories/loyaltyRepo.ts';
import { startCompanionSession } from '../db/repositories/sessionRepo.ts';
import type { CatWelfareSnapshot } from '../db/repositories/welfareRepo.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
import { assetUrl } from '../utils/assetUrl.ts';
import { CatGachaModal } from './CatGachaModal.tsx';
import { CustomerLookupBar } from './CustomerLookupBar.tsx';

interface PackagePickerModalProps {
  store: Store;
  user: User;
  activeShift: Shift | null;
  tables: DiningTable[];
  sessionPackages: MenuItem[];
  drinks: MenuItem[];
  treats: MenuItem[];
  catSnapshots: CatWelfareSnapshot[];
  tierConfigs: CatTierMeta[];
  welfareSettings: WelfareSettings;
  initialTableId?: string | null;
  initialCatId?: string | null;
  initialWasGacha?: boolean;
  onClose: () => void;
  onStarted: (message: string) => Promise<void> | void;
}

export function PackagePickerModal({
  store,
  user,
  activeShift,
  tables,
  sessionPackages,
  drinks,
  treats,
  catSnapshots,
  tierConfigs,
  welfareSettings,
  initialTableId = null,
  initialCatId = null,
  initialWasGacha = false,
  onClose,
  onStarted,
}: PackagePickerModalProps) {
  const { locale, t } = useI18n();

  const defaultPkg =
    sessionPackages.find((p) => p.duration_min === 60) ?? sessionPackages[0] ?? null;

  const [selectedTableId, setSelectedTableId] = useState<string>(initialTableId ?? '');
  const [selectedPkgId, setSelectedPkgId] = useState<string>(defaultPkg?.id ?? '');
  const [selectedDrinkId, setSelectedDrinkId] = useState<string>('');
  const [selectedCatId, setSelectedCatId] = useState<string | null>(initialCatId);
  const [wasGacha, setWasGacha] = useState<boolean>(initialWasGacha);
  const [treatQty, setTreatQty] = useState<number>(0);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerSummary | null>(null);
  const [showGacha, setShowGacha] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedPkg = sessionPackages.find((p) => p.id === selectedPkgId) ?? defaultPkg;
  const selectedDrink = drinks.find((d) => d.id === selectedDrinkId) ?? null;
  const defaultTreat = treats[0] ?? null;

  const eligibleCats = catSnapshots.filter((s) => s.isEligibleForAssignment);
  const selectedCatSnap = selectedCatId
    ? eligibleCats.find((s) => s.cat.id === selectedCatId) ?? null
    : null;

  const tierSurcharge = selectedCatSnap
    ? (tierConfigs.find((tc) => tc.tier === selectedCatSnap.cat.tier)?.surcharge_vnd ?? 0)
    : 0;
  const maxTreatsAllowed = Math.min(
    welfareSettings.max_treats_per_session,
    selectedCatSnap ? selectedCatSnap.cat.daily_treat_limit : welfareSettings.max_treats_per_session,
  );
  const effectiveTreatQty = Math.min(treatQty, maxTreatsAllowed);
  const treatsCost = effectiveTreatQty * (defaultTreat?.price_vnd ?? 0);
  const estimatedTotal = (selectedPkg?.price_vnd ?? 0) + tierSurcharge + treatsCost;

  const handleStart = async () => {
    if (!selectedPkg || busy) return;
    setBusy(true);
    setError(null);
    try {
      await startCompanionSession(db, {
        storeId: store.id,
        tableId: selectedTableId || null,
        shiftId: activeShift?.id ?? null,
        customerId: selectedCustomer?.customer.id ?? null,
        userId: user.id,
        packageItem: selectedPkg,
        bundledDrinkItem: selectedPkg.includes_drink ? selectedDrink : null,
        catId: selectedCatSnap?.cat.id ?? null,
        treatItem: effectiveTreatQty > 0 ? defaultTreat : null,
        treatsQty: effectiveTreatQty,
        wasGacha,
        locale,
      });
      await onStarted(t.sessions.startedToast);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.startsWith('CAT_NOT_ELIGIBLE')) {
        setError(t.sessions.catBlockedErr);
      } else if (msg.startsWith('TREAT_')) {
        setError(t.sessions.treatLimitErr);
      } else {
        setError(msg || 'Error');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-sheet">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 style={{ fontSize: '1.2rem' }}>{t.sessions.pickerTitle}</h2>
            <span style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>
              {t.sessions.pickerSubtitle}
            </span>
          </div>
          <button type="button" className="qty-btn" aria-label={t.sell.cancel} onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {/* Optional Opt-In Customer Lookup (shows favorite cat at session start!) */}
        <CustomerLookupBar
          storeId={store.id}
          cats={catSnapshots.map((s) => s.cat)}
          selectedCustomer={selectedCustomer}
          onSelectCustomer={(cust) => {
            setSelectedCustomer(cust);
            if (cust?.favoriteCatIds[0] && !selectedCatId) {
              const favEligible = eligibleCats.find((s) => s.cat.id === cust.favoriteCatIds[0]);
              if (favEligible) {
                setSelectedCatId(favEligible.cat.id);
              }
            }
          }}
        />

        {/* Table Picker */}
        <label className="field-label">
          <span>{t.tables.title}</span>
          <select
            className="field-select"
            value={selectedTableId}
            onChange={(e) => setSelectedTableId(e.target.value)}
          >
            <option value="">{t.sell.takeaway}</option>
            {tables.map((tbl) => (
              <option key={tbl.id} value={tbl.id}>
                {tbl.label}
              </option>
            ))}
          </select>
        </label>

        {/* S8 Duration Package Cards */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <strong style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
            {t.sessions.choosePackage}
          </strong>
          {sessionPackages.map((pkg) => {
            const active = selectedPkg?.id === pkg.id;
            return (
              <button
                key={pkg.id}
                type="button"
                className="paper-card"
                style={{
                  padding: '12px 14px',
                  textAlign: 'left',
                  cursor: 'pointer',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px',
                  borderWidth: '1.5px',
                  borderColor: active ? 'var(--wash-matcha-ink)' : 'var(--paper-border)',
                  background: active ? 'var(--wash-matcha-bg)' : 'var(--paper-card)',
                }}
                onClick={() => setSelectedPkgId(pkg.id)}
              >
                <div style={{ minWidth: 0 }}>
                  <div className="font-display" style={{ fontWeight: 700, fontSize: '0.98rem' }}>
                    {locale === 'vi' ? pkg.name_vi : pkg.name_en}
                  </div>
                  {pkg.includes_drink && (
                    <span style={{ fontSize: '0.75rem', color: 'var(--ink-secondary)' }}>
                      {t.sessions.includesDrink}
                    </span>
                  )}
                </div>
                <strong className="tabular-nums" style={{ color: 'var(--wash-espresso-ink)', flexShrink: 0 }}>
                  {formatVnd(pkg.price_vnd, locale)}
                </strong>
              </button>
            );
          })}
        </div>

        {/* Optional Included Drink */}
        {selectedPkg?.includes_drink && drinks.length > 0 && (
          <label className="field-label">
            <span>{t.sessions.chooseDrink}</span>
            <select
              className="field-select"
              value={selectedDrinkId}
              onChange={(e) => setSelectedDrinkId(e.target.value)}
            >
              <option value="">{t.sessions.noDrink}</option>
              {drinks.map((drink) => (
                <option key={drink.id} value={drink.id}>
                  {locale === 'vi' ? drink.name_vi : drink.name_en}
                </option>
              ))}
            </select>
          </label>
        )}

        {/* Companion Cat Selector (Welfare-Eligible Only + Any + Gacha) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <strong style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
              {t.sessions.chooseCat}
            </strong>
            <button
              type="button"
              className="wash-pill wash-lavender"
              style={{ cursor: 'pointer', minHeight: '36px' }}
              onClick={() => setShowGacha(true)}
            >
              <Sparkles size={14} />
              <span>{t.sessions.rollGacha}</span>
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <button
              type="button"
              className="tap-btn"
              style={{
                minHeight: '46px',
                padding: '6px 14px',
                fontSize: '0.8rem',
                background: selectedCatId === null ? 'var(--wash-matcha-bg)' : 'var(--paper-canvas)',
                borderColor:
                  selectedCatId === null ? 'var(--wash-matcha-ink)' : 'var(--paper-border-strong)',
              }}
              onClick={() => {
                setSelectedCatId(null);
                setWasGacha(false);
              }}
            >
              {t.sessions.anyCat}
            </button>

            {eligibleCats.map((snap) => {
              const active = selectedCatId === snap.cat.id;
              const surcharge =
                tierConfigs.find((tc) => tc.tier === snap.cat.tier)?.surcharge_vnd ?? 0;
              return (
                <button
                  key={snap.cat.id}
                  type="button"
                  className="tap-btn"
                  style={{
                    minHeight: '46px',
                    padding: '4px 12px 4px 6px',
                    fontSize: '0.8rem',
                    background: active ? 'var(--wash-lavender-bg)' : 'var(--paper-canvas)',
                    borderColor: active ? 'var(--wash-lavender-ink)' : 'var(--paper-border-strong)',
                  }}
                  onClick={() => {
                    setSelectedCatId(snap.cat.id);
                    setWasGacha(false);
                  }}
                >
                  <img
                    src={assetUrl(snap.cat.photo_uri)}
                    alt={snap.cat.name}
                    className="watercolor-art"
                    style={{ width: '32px', height: '32px', borderRadius: '50%' }}
                  />
                  <span>
                    {snap.cat.name}
                    {surcharge > 0 ? ` (+${surcharge / 1000}k)` : ''}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Approved Cat Treats Stepper */}
        {defaultTreat && maxTreatsAllowed > 0 && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--paper-canvas)',
              border: '1px solid var(--paper-border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>
                {locale === 'vi' ? defaultTreat.name_vi : defaultTreat.name_en}
              </div>
              <div style={{ fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
                {formatVnd(defaultTreat.price_vnd, locale)} · {t.sessions.treatsLimitNote}{' '}
                {maxTreatsAllowed}
              </div>
            </div>
            <div className="qty-stepper">
              <button
                type="button"
                className="qty-btn"
                disabled={effectiveTreatQty <= 0}
                onClick={() => setTreatQty((q) => Math.max(0, q - 1))}
              >
                <Minus size={15} />
              </button>
              <span className="tabular-nums" style={{ minWidth: '22px', textAlign: 'center', fontWeight: 700 }}>
                {effectiveTreatQty}
              </span>
              <button
                type="button"
                className="qty-btn"
                disabled={effectiveTreatQty >= maxTreatsAllowed}
                onClick={() => setTreatQty((q) => Math.min(maxTreatsAllowed, q + 1))}
              >
                <Plus size={15} />
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="wash-pill wash-rose" role="alert">
            {error}
          </div>
        )}

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingTop: '6px',
            borderTop: '1px solid var(--paper-border)',
          }}
        >
          <span style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
            {t.sessions.estimatedTotal}
          </span>
          <strong className="font-display tabular-nums" style={{ fontSize: '1.2rem' }}>
            {formatVnd(estimatedTotal, locale)}
          </strong>
        </div>

        <button
          type="button"
          className="tap-btn tap-btn-primary"
          disabled={!selectedPkg || busy}
          onClick={() => void handleStart()}
        >
          <Play size={18} />
          <span>{t.sessions.startBtn}</span>
        </button>

        {showGacha && (
          <CatGachaModal
            snapshots={catSnapshots}
            tierConfigs={tierConfigs}
            onClose={() => setShowGacha(false)}
            onSelectCat={(cat: Cat) => {
              setSelectedCatId(cat.id);
              setWasGacha(true);
              setShowGacha(false);
            }}
          />
        )}
      </div>
    </div>
  );
}
