import { useState } from 'react';
import { Banknote, QrCode, X } from 'lucide-react';
import { formatVnd } from '@meo/shared';
import { useI18n } from '../i18n/I18nContext.tsx';

interface CashPaymentModalProps {
  totalVnd: number;
  tableLabel: string;
  onClose: () => void;
  onConfirmCash: (tenderedVnd: number) => Promise<void>;
}

const QUICK_DENOMS = [50_000, 100_000, 200_000, 500_000];

export function CashPaymentModal({
  totalVnd,
  tableLabel,
  onClose,
  onConfirmCash,
}: CashPaymentModalProps) {
  const { locale, t } = useI18n();
  const [tendered, setTendered] = useState<number>(totalVnd);
  const [busy, setBusy] = useState(false);

  const changeVnd = tendered - totalVnd;
  const canConfirm = tendered >= totalVnd && !busy;

  const handleConfirm = async () => {
    if (!canConfirm) return;
    setBusy(true);
    try {
      await onConfirmCash(tendered);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-sheet">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 style={{ fontSize: '1.25rem' }}>{t.cash.title}</h2>
            <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>{tableLabel}</span>
          </div>
          <button type="button" className="qty-btn" aria-label={t.sell.cancel} onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {/* Amount Due */}
        <div
          className="paper-card"
          style={{
            padding: '16px',
            background: 'var(--paper-canvas)',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
            {t.cash.amountDue}
          </span>
          <strong className="font-display tabular-nums" style={{ fontSize: '2rem' }}>
            {formatVnd(totalVnd, locale)}
          </strong>
        </div>

        {/* Quick VND Bill Chips */}
        <div className="denom-grid">
          <button
            type="button"
            className="tap-btn"
            style={{
              background: tendered === totalVnd ? 'var(--wash-matcha-bg)' : 'var(--paper-card)',
              borderColor: tendered === totalVnd ? 'var(--wash-matcha-ink)' : 'var(--paper-border-strong)',
              color: tendered === totalVnd ? 'var(--wash-matcha-ink)' : 'var(--ink-primary)',
              fontSize: '0.84rem',
            }}
            onClick={() => setTendered(totalVnd)}
          >
            {t.cash.exactAmount}
          </button>
          {QUICK_DENOMS.map((bill) => (
            <button
              key={bill}
              type="button"
              className="tap-btn tabular-nums"
              style={{
                background: tendered === bill ? 'var(--wash-matcha-bg)' : 'var(--paper-card)',
                borderColor: tendered === bill ? 'var(--wash-matcha-ink)' : 'var(--paper-border-strong)',
                fontSize: '0.84rem',
              }}
              onClick={() => setTendered(bill)}
            >
              {bill / 1000}k
            </button>
          ))}
          <button
            type="button"
            className="tap-btn tabular-nums"
            style={{ fontSize: '0.84rem' }}
            onClick={() => setTendered((prev) => prev + 10_000)}
          >
            +10k
          </button>
        </div>

        <label className="field-label">
          <span>{t.cash.tendered}</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            step={1000}
            className="field-input tabular-nums"
            value={tendered}
            onChange={(e) => setTendered(Math.max(0, Math.trunc(Number(e.target.value) || 0)))}
          />
        </label>

        {/* Change / Insufficient banner */}
        <div
          className={`wash-pill ${changeVnd >= 0 ? 'wash-matcha' : 'wash-rose'}`}
          style={{ justifyContent: 'space-between', padding: '12px 16px', fontSize: '0.95rem' }}
        >
          <span>{changeVnd >= 0 ? t.cash.changeDue : t.cash.insufficient}</span>
          <strong className="tabular-nums">{formatVnd(Math.abs(changeVnd), locale)}</strong>
        </div>

        <button
          type="button"
          className="tap-btn tap-btn-primary"
          disabled={!canConfirm}
          onClick={handleConfirm}
        >
          <Banknote size={20} />
          <span>{t.cash.confirmPay}</span>
        </button>

        <button
          type="button"
          className="tap-btn"
          disabled
          style={{ opacity: 0.6, cursor: 'not-allowed', fontSize: '0.82rem' }}
        >
          <QrCode size={18} />
          <span>{t.cash.qrComingSoon}</span>
        </button>
      </div>
    </div>
  );
}
