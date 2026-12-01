import { useEffect, useState } from 'react';
import { AlertTriangle, BarChart3, CheckCircle2, TrendingUp } from 'lucide-react';
import { formatVnd } from '@meo/shared';
import { db } from '../db/database.ts';
import {
  buildOwnerDashboardReport,
  type OwnerDashboardReport,
} from '../db/repositories/reportRepo.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
import { assetUrl } from '../utils/assetUrl.ts';

interface OwnerDashboardPanelProps {
  storeId: string;
  refreshKey: number;
}

export function OwnerDashboardPanel({ storeId, refreshKey }: OwnerDashboardPanelProps) {
  const { locale, t } = useI18n();
  const [scope, setScope] = useState<'today' | 'all'>('today');
  const [report, setReport] = useState<OwnerDashboardReport | null>(null);

  useEffect(() => {
    let active = true;
    buildOwnerDashboardReport(db, storeId, scope).then((res) => {
      if (active) setReport(res);
    });
    return () => {
      active = false;
    };
  }, [storeId, scope, refreshKey]);

  if (!report) return null;

  // Show business hours 07..22 (plus any outside hour that has sales)
  const visibleHours = report.salesByHour.filter(
    (b) => (b.hour >= 7 && b.hour <= 22) || b.salesVnd > 0,
  );
  const maxHourSales = Math.max(1, ...visibleHours.map((b) => b.salesVnd));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Scope switcher */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <BarChart3 size={20} color="var(--wash-matcha-ink)" />
          <h3 style={{ fontSize: '1.15rem' }}>{t.dashboard.tabOwner}</h3>
        </div>
        <div className="lang-switch" role="group">
          <button
            type="button"
            style={{ minHeight: '36px', padding: '0 12px', fontSize: '0.8rem' }}
            aria-pressed={scope === 'today'}
            onClick={() => setScope('today')}
          >
            {t.dashboard.scopeToday}
          </button>
          <button
            type="button"
            style={{ minHeight: '36px', padding: '0 12px', fontSize: '0.8rem' }}
            aria-pressed={scope === 'all'}
            onClick={() => setScope('all')}
          >
            {t.dashboard.scopeAll}
          </button>
        </div>
      </div>

      {/* S4 KPI Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
        <div className="paper-card" style={{ padding: '12px 10px', textAlign: 'center' }}>
          <div style={{ fontSize: '0.72rem', color: 'var(--ink-secondary)' }}>{t.dashboard.kpiSales}</div>
          <strong className="font-display tabular-nums" style={{ fontSize: 'clamp(0.95rem, 3.2vw, 1.35rem)' }}>
            {formatVnd(report.totalSalesVnd, locale)}
          </strong>
        </div>
        <div className="paper-card" style={{ padding: '12px 10px', textAlign: 'center' }}>
          <div style={{ fontSize: '0.72rem', color: 'var(--ink-secondary)' }}>{t.dashboard.kpiOrders}</div>
          <strong className="font-display tabular-nums" style={{ fontSize: 'clamp(1rem, 3.4vw, 1.4rem)' }}>
            {report.orderCount}
          </strong>
        </div>
        <div className="paper-card" style={{ padding: '12px 10px', textAlign: 'center' }}>
          <div style={{ fontSize: '0.72rem', color: 'var(--ink-secondary)' }}>{t.dashboard.kpiAvg}</div>
          <strong className="font-display tabular-nums" style={{ fontSize: 'clamp(0.95rem, 3.2vw, 1.35rem)' }}>
            {formatVnd(report.avgTicketVnd, locale)}
          </strong>
        </div>
      </div>

      {/* S4 Sales by Hour Watercolor Bar Chart */}
      <div className="paper-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <strong style={{ fontSize: '0.92rem' }}>{t.dashboard.salesByHour}</strong>
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            gap: '4px',
            height: '130px',
            paddingTop: '12px',
            borderBottom: '1.5px solid var(--paper-border-strong)',
          }}
        >
          {visibleHours.map((b) => {
            const pct = b.salesVnd > 0 ? Math.max(8, Math.round((b.salesVnd / maxHourSales) * 100)) : 3;
            return (
              <div
                key={b.hour}
                title={`${String(b.hour).padStart(2, '0')}:00 — ${formatVnd(b.salesVnd, locale)} (${b.orderCount})`}
                style={{
                  flex: '1 1 0',
                  minWidth: 0,
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'flex-end',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <div
                  style={{
                    width: '100%',
                    maxWidth: '22px',
                    height: `${pct}%`,
                    borderRadius: '6px 6px 2px 2px',
                    background:
                      b.salesVnd > 0
                        ? 'linear-gradient(180deg, #528560, #2f5a3b)'
                        : 'var(--paper-elevated)',
                    transition: 'height 0.25s ease',
                  }}
                />
                <span className="tabular-nums" style={{ fontSize: '0.62rem', color: 'var(--ink-muted)' }}>
                  {b.hour}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Top Items + Cash Reconciliation Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: '12px' }}>
        <div className="paper-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <strong style={{ fontSize: '0.92rem' }}>{t.dashboard.topItems}</strong>
          {report.topItems.length === 0 ? (
            <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>{t.dashboard.noSalesYet}</span>
          ) : (
            report.topItems.map((item, idx) => (
              <div
                key={item.itemId}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '6px 0',
                  borderBottom: '1px solid var(--paper-border)',
                  fontSize: '0.82rem',
                }}
              >
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  <strong>{idx + 1}.</strong> {item.name}
                </span>
                <span className="tabular-nums" style={{ flexShrink: 0, fontWeight: 700 }}>
                  {item.qty}× · {formatVnd(item.revenueVnd, locale)}
                </span>
              </div>
            ))
          )}
        </div>

        {/* Cash Variance & Low-Stock */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div className="paper-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <strong style={{ fontSize: '0.92rem' }}>{t.dashboard.cashReconcile}</strong>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.9rem' }}>
              <span className="tabular-nums">
                {formatVnd(report.cashCountedVnd, locale)} / {formatVnd(report.cashExpectedVnd, locale)}
              </span>
              <span
                className={`wash-pill tabular-nums ${
                  report.cashVarianceVnd === 0 ? 'wash-matcha' : 'wash-peach'
                }`}
              >
                Δ {report.cashVarianceVnd > 0 ? '+' : ''}
                {formatVnd(report.cashVarianceVnd, locale)}
              </span>
            </div>
          </div>

          <div
            className="paper-card"
            style={{
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              background: report.lowStockItems.length > 0 ? 'var(--wash-rose-bg)' : 'var(--wash-matcha-bg)',
              borderColor:
                report.lowStockItems.length > 0 ? 'var(--wash-rose-border)' : 'var(--wash-matcha-border)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '0.9rem' }}>
              {report.lowStockItems.length > 0 ? (
                <AlertTriangle size={16} color="var(--wash-rose-ink)" />
              ) : (
                <CheckCircle2 size={16} color="var(--wash-matcha-ink)" />
              )}
              <span>
                {t.dashboard.lowStockTitle} ({report.lowStockItems.length})
              </span>
            </div>
            {report.lowStockItems.length === 0 ? (
              <span style={{ fontSize: '0.8rem', color: 'var(--wash-matcha-ink)' }}>
                {t.dashboard.allStockOk}
              </span>
            ) : (
              report.lowStockItems.map((s) => (
                <div
                  key={s.ingredient.id}
                  style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'var(--wash-rose-ink)' }}
                >
                  <span>{s.ingredient.name}</span>
                  <strong className="tabular-nums">
                    {s.balance} / {s.ingredient.reorder_level} {s.ingredient.unit}
                  </strong>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Sessions per Cat */}
      <div className="paper-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <strong style={{ fontSize: '0.92rem' }}>{t.dashboard.sessionsPerCat}</strong>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {report.sessionsPerCat.map(({ cat, sessionCount }) => (
            <div
              key={cat.id}
              className="wash-pill wash-lavender"
              style={{ padding: '4px 12px 4px 4px', gap: '8px' }}
            >
              <img
                src={assetUrl(cat.photo_uri)}
                alt={cat.name}
                className="watercolor-art"
                style={{ width: '28px', height: '28px', borderRadius: '50%' }}
              />
              <span>{cat.name}</span>
              <strong className="tabular-nums">{sessionCount}</strong>
            </div>
          ))}
        </div>
      </div>

      {/* Ingredient Cost & Margin per Item */}
      <div className="paper-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <TrendingUp size={17} color="var(--wash-matcha-ink)" />
          <strong style={{ fontSize: '0.92rem' }}>{t.dashboard.itemMargins}</strong>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {report.itemMargins.map((m) => (
            <div
              key={m.item.id}
              style={{
                padding: '8px 10px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--paper-canvas)',
                border: '1px solid var(--paper-border)',
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '6px',
                fontSize: '0.8rem',
              }}
            >
              <strong style={{ flex: '1 1 130px' }}>
                {locale === 'vi' ? m.item.name_vi : m.item.name_en}
              </strong>
              <span className="tabular-nums" style={{ color: 'var(--ink-secondary)' }}>
                {t.dashboard.costCol}: {formatVnd(m.ingredientCostVnd, locale)} /{' '}
                {formatVnd(m.priceVnd, locale)}
              </span>
              <span className="wash-pill wash-matcha tabular-nums" style={{ padding: '2px 8px', fontSize: '0.74rem' }}>
                {t.dashboard.marginCol}: {formatVnd(m.marginVnd, locale)} ({m.marginPct}%)
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
