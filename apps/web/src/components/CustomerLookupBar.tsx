import { useState } from 'react';
import { Heart, Search, UserCheck, UserPlus, X } from 'lucide-react';
import type { Cat } from '@meo/shared';
import { db } from '../db/database.ts';
import {
  findCustomerByPhone,
  registerOptInCustomer,
  type CustomerSummary,
} from '../db/repositories/loyaltyRepo.ts';
import { useI18n } from '../i18n/I18nContext.tsx';

interface CustomerLookupBarProps {
  storeId: string;
  cats: Cat[];
  selectedCustomer: CustomerSummary | null;
  onSelectCustomer: (customer: CustomerSummary | null) => void;
}

export function CustomerLookupBar({
  storeId,
  cats,
  selectedCustomer,
  onSelectCustomer,
}: CustomerLookupBarProps) {
  const { t } = useI18n();
  const [phoneQuery, setPhoneQuery] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [showRegister, setShowRegister] = useState(false);
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regFavCatId, setRegFavCatId] = useState('');

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneQuery.trim()) return;
    setNotFound(false);
    const found = await findCustomerByPhone(db, storeId, phoneQuery);
    if (found) {
      onSelectCustomer(found);
      setPhoneQuery('');
    } else {
      setNotFound(true);
      setRegPhone(phoneQuery.trim());
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regName.trim() || !regPhone.trim()) return;
    const created = await registerOptInCustomer(db, {
      storeId,
      displayName: regName.trim(),
      phone: regPhone.trim(),
      favoriteCatId: regFavCatId || null,
    });
    onSelectCustomer(created);
    setShowRegister(false);
    setNotFound(false);
    setRegName('');
    setRegPhone('');
    setRegFavCatId('');
    setPhoneQuery('');
  };

  if (selectedCustomer) {
    const favCat = cats.find((c) => selectedCustomer.favoriteCatIds.includes(c.id));
    return (
      <div
        className="paper-card"
        style={{
          padding: '8px 12px',
          background: 'var(--wash-matcha-bg)',
          borderColor: 'var(--wash-matcha-border)',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', fontSize: '0.8rem' }}>
          <UserCheck size={16} color="var(--wash-matcha-ink)" />
          <strong>{selectedCustomer.customer.display_name}</strong>
          <span className="wash-pill wash-espresso tabular-nums" style={{ padding: '2px 8px', fontSize: '0.72rem' }}>
            {selectedCustomer.pointsBalance} {t.loyalty.pointsLabel} · {selectedCustomer.stampsBalance}{' '}
            {t.loyalty.stampsLabel}
          </span>
          {favCat && (
            <span className="wash-pill wash-lavender" style={{ padding: '2px 8px', fontSize: '0.72rem' }}>
              <Heart size={11} /> {t.loyalty.favCatLabel} {favCat.name}
            </span>
          )}
        </div>
        <button
          type="button"
          className="qty-btn"
          style={{ width: '32px', height: '32px' }}
          aria-label="Clear customer"
          onClick={() => onSelectCustomer(null)}
        >
          <X size={15} />
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <form onSubmit={handleLookup} style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
        <input
          type="tel"
          className="field-input"
          style={{ minHeight: '42px', fontSize: '0.82rem', padding: '6px 10px' }}
          value={phoneQuery}
          onChange={(e) => {
            setPhoneQuery(e.target.value);
            setNotFound(false);
          }}
          placeholder={t.loyalty.lookupPlaceholder}
        />
        <button
          type="submit"
          className="tap-btn"
          style={{ minHeight: '42px', padding: '6px 12px', fontSize: '0.78rem', flexShrink: 0 }}
        >
          <Search size={15} />
          <span>{t.loyalty.findBtn}</span>
        </button>
        <button
          type="button"
          className="tap-btn"
          aria-label={t.loyalty.registerBtn}
          style={{ minHeight: '42px', minWidth: '42px', padding: '6px 10px', fontSize: '0.78rem', flexShrink: 0 }}
          onClick={() => {
            setRegPhone(phoneQuery.trim());
            setShowRegister(true);
          }}
        >
          <UserPlus size={15} />
        </button>
      </form>

      {notFound && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '6px', fontSize: '0.76rem', color: 'var(--wash-peach-ink)' }}>
          <span>{t.loyalty.noCustomerFound}</span>
          <button
            type="button"
            className="wash-pill wash-matcha"
            style={{ cursor: 'pointer', padding: '3px 10px', fontSize: '0.74rem' }}
            onClick={() => setShowRegister(true)}
          >
            {t.loyalty.registerBtn}
          </button>
        </div>
      )}

      {showRegister && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal-sheet" onSubmit={handleRegister}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: '1.12rem' }}>{t.loyalty.registerTitle}</h3>
              <button type="button" className="qty-btn" onClick={() => setShowRegister(false)}>
                <X size={18} />
              </button>
            </div>
            <label className="field-label">
              <span>{t.loyalty.customerName}</span>
              <input
                type="text"
                required
                className="field-input"
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
              />
            </label>
            <label className="field-label">
              <span>{t.loyalty.customerPhone}</span>
              <input
                type="tel"
                required
                className="field-input tabular-nums"
                value={regPhone}
                onChange={(e) => setRegPhone(e.target.value)}
              />
            </label>
            <label className="field-label">
              <span>{t.loyalty.favoriteCat}</span>
              <select
                className="field-select"
                value={regFavCatId}
                onChange={(e) => setRegFavCatId(e.target.value)}
              >
                <option value="">—</option>
                {cats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
              {t.loyalty.consentNote}
            </p>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button type="button" className="tap-btn" style={{ flex: 1 }} onClick={() => setShowRegister(false)}>
                {t.sell.cancel}
              </button>
              <button type="submit" className="tap-btn tap-btn-primary" style={{ flex: 2 }}>
                {t.loyalty.registerBtn}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
