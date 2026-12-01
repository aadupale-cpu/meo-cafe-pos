import { useEffect, useState } from 'react';
import { Download, Heart, Trash2, Users } from 'lucide-react';
import type { Cat, User } from '@meo/shared';
import { db } from '../db/database.ts';
import {
  anonymizeCustomer,
  exportCustomerDataBundle,
  listActiveCustomers,
  type CustomerSummary,
} from '../db/repositories/loyaltyRepo.ts';
import { useI18n } from '../i18n/I18nContext.tsx';

interface LoyaltyPanelProps {
  storeId: string;
  user: User;
  cats: Cat[];
  onMutated: (message: string) => Promise<void> | void;
}

export function LoyaltyPanel({ storeId, user, cats, onMutated }: LoyaltyPanelProps) {
  const { t } = useI18n();
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);

  const load = async () => {
    const list = await listActiveCustomers(db, storeId);
    setCustomers(list);
  };

  useEffect(() => {
    void load();
  }, [storeId]);

  const catMap = new Map(cats.map((c) => [c.id, c.name]));

  const handleExportJson = async (customerId: string, name: string) => {
    const bundle = await exportCustomerDataBundle(db, customerId);
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `customer-${name.toLowerCase().replace(/\s+/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleAnonymize = async (customerId: string) => {
    if (!window.confirm(t.loyalty.anonymizeConfirm)) return;
    await anonymizeCustomer(db, {
      storeId,
      customerId,
      userId: user.id,
    });
    await load();
    await onMutated(t.loyalty.anonymizedToast);
  };

  return (
    <div className="paper-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Users size={19} color="var(--wash-matcha-ink)" />
        <h3 style={{ fontSize: '1.1rem' }}>
          {t.loyalty.panelTitle} ({customers.length})
        </h3>
      </div>

      {customers.length === 0 ? (
        <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
          {t.loyalty.emptyCustomers}
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {customers.map((entry) => {
            const favNames = entry.favoriteCatIds
              .map((id) => catMap.get(id))
              .filter(Boolean)
              .join(', ');
            return (
              <div
                key={entry.customer.id}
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
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '180px', flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <strong>{entry.customer.display_name}</strong>
                    <span className="tabular-nums" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                      {entry.customer.contact}
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    <span className="wash-pill wash-matcha tabular-nums" style={{ padding: '2px 8px', fontSize: '0.74rem' }}>
                      {entry.pointsBalance} {t.loyalty.pointsLabel} · {entry.stampsBalance}{' '}
                      {t.loyalty.stampsLabel}
                    </span>
                    {favNames && (
                      <span className="wash-pill wash-lavender" style={{ padding: '2px 8px', fontSize: '0.74rem' }}>
                        <Heart size={11} /> {favNames}
                      </span>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    className="tap-btn"
                    style={{ minHeight: '40px', padding: '6px 10px', fontSize: '0.76rem' }}
                    onClick={() => void handleExportJson(entry.customer.id, entry.customer.display_name)}
                  >
                    <Download size={14} />
                    <span>{t.loyalty.exportJson}</span>
                  </button>
                  <button
                    type="button"
                    className="tap-btn"
                    style={{
                      minHeight: '40px',
                      padding: '6px 10px',
                      fontSize: '0.76rem',
                      color: 'var(--wash-rose-ink)',
                      borderColor: 'var(--wash-rose-border)',
                    }}
                    onClick={() => void handleAnonymize(entry.customer.id)}
                  >
                    <Trash2 size={14} />
                    <span>{t.loyalty.anonymizeBtn}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
