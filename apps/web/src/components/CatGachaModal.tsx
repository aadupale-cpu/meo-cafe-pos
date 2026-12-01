import { useState } from 'react';
import { Check, RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react';
import { formatVnd, type Cat, type CatTier, type CatTierMeta } from '@meo/shared';
import {
  rollMysteryCat,
  type CatWelfareSnapshot,
} from '../db/repositories/welfareRepo.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
import { assetUrl } from '../utils/assetUrl.ts';

interface CatGachaModalProps {
  snapshots: CatWelfareSnapshot[];
  tierConfigs: CatTierMeta[];
  onClose: () => void;
  onSelectCat: (cat: Cat) => void;
}

export function CatGachaModal({
  snapshots,
  tierConfigs,
  onClose,
  onSelectCat,
}: CatGachaModalProps) {
  const { locale, t } = useI18n();
  const [tierFilter, setTierFilter] = useState<CatTier | 'all'>('all');
  const [rolling, setRolling] = useState(false);
  const [result, setResult] = useState<CatWelfareSnapshot | null>(null);

  const eligibleInFilter = snapshots.filter(
    (s) => s.isEligibleForAssignment && (tierFilter === 'all' || s.cat.tier === tierFilter),
  );

  const getTierMeta = (tier: CatTier) => tierConfigs.find((tc) => tc.tier === tier);

  const handleRoll = () => {
    if (eligibleInFilter.length === 0 || rolling) return;
    setRolling(true);
    window.setTimeout(() => {
      const picked = rollMysteryCat({
        snapshots,
        tierFilter,
        excludeCatId: result?.cat.id ?? null,
      });
      setResult(picked);
      setRolling(false);
    }, 750);
  };

  const resultTierMeta = result ? getTierMeta(result.cat.tier) : null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-sheet">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Sparkles size={20} color="var(--wash-lavender-ink)" />
            <h2 style={{ fontSize: '1.2rem' }}>{t.gacha.title}</h2>
          </div>
          <button type="button" className="qty-btn" aria-label={t.sell.cancel} onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
          {t.gacha.subtitle}
        </p>

        {/* Tier filter pills */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          <button
            type="button"
            className="tap-btn"
            style={{
              minHeight: '40px',
              padding: '6px 12px',
              fontSize: '0.8rem',
              background: tierFilter === 'all' ? 'var(--wash-lavender-bg)' : 'var(--paper-card)',
              borderColor:
                tierFilter === 'all' ? 'var(--wash-lavender-ink)' : 'var(--paper-border-strong)',
            }}
            onClick={() => {
              setTierFilter('all');
              setResult(null);
            }}
          >
            {t.gacha.tierAny}
          </button>
          {tierConfigs.map((tc) => (
            <button
              key={tc.tier}
              type="button"
              className="tap-btn"
              style={{
                minHeight: '40px',
                padding: '6px 12px',
                fontSize: '0.8rem',
                background: tierFilter === tc.tier ? 'var(--wash-lavender-bg)' : 'var(--paper-card)',
                borderColor:
                  tierFilter === tc.tier ? 'var(--wash-lavender-ink)' : 'var(--paper-border-strong)',
              }}
              onClick={() => {
                setTierFilter(tc.tier);
                setResult(null);
              }}
            >
              {locale === 'vi' ? tc.label_vi : tc.label_en}
            </button>
          ))}
        </div>

        {/* Gacha Stage */}
        <div className="gacha-stage">
          <span className="wash-pill wash-matcha">
            <ShieldCheck size={14} />
            <span className="tabular-nums">
              {eligibleInFilter.length} {t.gacha.eligibleCount}
            </span>
          </span>

          {eligibleInFilter.length === 0 ? (
            <div style={{ padding: '10px 6px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <img
                src={assetUrl('/art/gacha-capsule-cat.jpg')}
                alt={t.gacha.noEligibleTitle}
                className="watercolor-art gacha-capsule-img"
                style={{ opacity: 0.55, margin: '0 auto' }}
              />
              <strong className="font-display" style={{ fontSize: '1.08rem' }}>
                {t.gacha.noEligibleTitle}
              </strong>
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                {t.gacha.noEligibleBody}
              </p>
            </div>
          ) : result && !rolling ? (
            <div key={result.cat.id} className="gacha-reveal-card">
              <div
                className="roster-avatar"
                style={{ width: '136px', height: '136px', borderColor: 'var(--wash-lavender-ink)' }}
              >
                <img
                  src={assetUrl(result.cat.photo_uri)}
                  alt={result.cat.name}
                  className="watercolor-art"
                />
              </div>
              <h3 style={{ fontSize: '1.45rem' }}>{result.cat.name}</h3>
              <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                {result.cat.breed}
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', justifyContent: 'center' }}>
                {resultTierMeta && (
                  <span className="wash-pill wash-peach">
                    {locale === 'vi' ? resultTierMeta.label_vi : resultTierMeta.label_en}
                    {resultTierMeta.surcharge_vnd > 0
                      ? ` · +${formatVnd(resultTierMeta.surcharge_vnd, locale)}`
                      : ''}
                  </span>
                )}
                {result.cat.tags.map((tag) => (
                  <span key={tag} className="wash-pill wash-espresso">
                    #{tag}
                  </span>
                ))}
              </div>
              <p style={{ margin: '4px 0 0', fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
                {locale === 'vi' ? result.cat.bio_vi : result.cat.bio_en}
              </p>
              {result.cat.favorite_treat && (
                <span style={{ fontSize: '0.78rem', color: 'var(--wash-matcha-ink)', fontWeight: 600 }}>
                  {t.cats.favoriteTreat}: {result.cat.favorite_treat}
                </span>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
              <img
                src={assetUrl('/art/gacha-capsule-cat.jpg')}
                alt={t.gacha.title}
                className={`watercolor-art gacha-capsule-img ${rolling ? 'rolling' : ''}`}
              />
              {rolling && (
                <strong style={{ fontSize: '0.92rem', color: 'var(--wash-lavender-ink)' }}>
                  {t.gacha.rolling}
                </strong>
              )}
            </div>
          )}

          <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
            {t.gacha.welfarePromise}
          </p>
        </div>

        {/* Actions */}
        {result && !rolling ? (
          <div style={{ display: 'flex', gap: '10px' }}>
            <button
              type="button"
              className="tap-btn"
              style={{ flex: 1 }}
              disabled={eligibleInFilter.length === 0}
              onClick={handleRoll}
            >
              <RefreshCw size={17} />
              <span>{t.gacha.rollAgain}</span>
            </button>
            <button
              type="button"
              className="tap-btn tap-btn-primary"
              style={{ flex: 1.5 }}
              onClick={() => onSelectCat(result.cat)}
            >
              <Check size={18} />
              <span>{t.gacha.selectThisCat}</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="tap-btn tap-btn-primary"
            style={{ background: 'var(--wash-lavender-ink)', borderColor: 'var(--wash-lavender-ink)' }}
            disabled={eligibleInFilter.length === 0 || rolling}
            onClick={handleRoll}
          >
            <Sparkles size={18} />
            <span>{rolling ? t.gacha.rolling : t.gacha.rollBtn}</span>
          </button>
        )}
      </div>
    </div>
  );
}
