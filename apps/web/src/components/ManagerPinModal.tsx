import { useState } from 'react';
import { ImagePlus, ShieldAlert, X } from 'lucide-react';
import { formatVnd, type User } from '@meo/shared';
import { db } from '../db/database.ts';
import { verifyManagerPin } from '../db/repositories/authRepo.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
import { compressImageFile } from '../utils/imageCompress.ts';

interface ManagerPinModalProps {
  mode: 'void' | 'discount' | 'manual_confirm';
  storeId: string;
  subtotalVnd?: number;
  onClose: () => void;
  onAuthorized: (payload: {
    manager: User;
    reason: string;
    discountVnd?: number;
    discountType?: 'fixed' | 'percent';
    proofPhotoUri?: string | null;
  }) => Promise<void> | void;
}

export function ManagerPinModal({
  mode,
  storeId,
  subtotalVnd = 0,
  onClose,
  onAuthorized,
}: ManagerPinModalProps) {
  const { locale, t } = useI18n();
  const [pin, setPin] = useState('');
  const [reason, setReason] = useState('');
  const [discountType, setDiscountType] = useState<'fixed' | 'percent'>('percent');
  const [discountInput, setDiscountInput] = useState<number>(10);
  const [proofPhotoUri, setProofPhotoUri] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const quickReasons =
    mode === 'void'
      ? t.managerGate.quickReasonsVoid
      : mode === 'discount'
        ? t.managerGate.quickReasonsDiscount
        : t.cash.quickReasonsManual;

  const title =
    mode === 'void'
      ? t.managerGate.voidTitle
      : mode === 'discount'
        ? t.managerGate.discountTitle
        : t.cash.manualConfirmTitle;

  const computedDiscountVnd =
    mode === 'discount'
      ? discountType === 'percent'
        ? Math.min(
            subtotalVnd,
            Math.round((subtotalVnd * Math.max(0, Math.min(100, discountInput))) / 100),
          )
        : Math.min(subtotalVnd, Math.max(0, Math.trunc(discountInput)))
      : 0;

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const compressed = await compressImageFile(file, 800, 0.8);
    setProofPhotoUri(compressed);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setError(t.managerGate.reasonRequired);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const manager = await verifyManagerPin(db, { storeId, pin });
      if (!manager) {
        setError(t.managerGate.invalidManagerPin);
        setPin('');
        return;
      }
      await onAuthorized({
        manager,
        reason: reason.trim(),
        discountVnd: mode === 'discount' ? computedDiscountVnd : undefined,
        discountType: mode === 'discount' ? discountType : undefined,
        proofPhotoUri: mode === 'manual_confirm' ? proofPhotoUri : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal-sheet" onSubmit={handleSubmit}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ShieldAlert size={20} color="var(--wash-rose-ink)" />
            <h2 style={{ fontSize: '1.1rem' }}>{title}</h2>
          </div>
          <button type="button" className="qty-btn" aria-label={t.sell.cancel} onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {mode === 'discount' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className="tap-btn"
                style={{
                  flex: 1,
                  background: discountType === 'percent' ? 'var(--wash-peach-bg)' : 'var(--paper-card)',
                  borderColor:
                    discountType === 'percent' ? 'var(--wash-peach-ink)' : 'var(--paper-border-strong)',
                  fontSize: '0.84rem',
                }}
                onClick={() => {
                  setDiscountType('percent');
                  setDiscountInput(10);
                }}
              >
                {t.managerGate.discountPercent}
              </button>
              <button
                type="button"
                className="tap-btn"
                style={{
                  flex: 1,
                  background: discountType === 'fixed' ? 'var(--wash-peach-bg)' : 'var(--paper-card)',
                  borderColor:
                    discountType === 'fixed' ? 'var(--wash-peach-ink)' : 'var(--paper-border-strong)',
                  fontSize: '0.84rem',
                }}
                onClick={() => {
                  setDiscountType('fixed');
                  setDiscountInput(10_000);
                }}
              >
                {t.managerGate.discountFixed}
              </button>
            </div>

            <label className="field-label">
              <span>
                {t.managerGate.discountAmountLabel} ({formatVnd(computedDiscountVnd, locale)})
              </span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={discountType === 'percent' ? 100 : subtotalVnd}
                className="field-input tabular-nums"
                value={discountInput}
                onChange={(e) => setDiscountInput(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>
          </div>
        )}

        {/* Quick reason chips */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
            {t.managerGate.reasonLabel}
          </span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {quickReasons.map((qr) => (
              <button
                key={qr}
                type="button"
                className="wash-pill wash-espresso"
                style={{ cursor: 'pointer', minHeight: '38px' }}
                onClick={() => setReason(qr)}
              >
                {qr}
              </button>
            ))}
          </div>
          <input
            type="text"
            className="field-input"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t.managerGate.reasonPlaceholder}
          />
        </div>

        {/* Optional proof photo for manual bank confirmation */}
        {mode === 'manual_confirm' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <label className="tap-btn" style={{ fontSize: '0.82rem', cursor: 'pointer' }}>
              <ImagePlus size={16} />
              <span>{t.cash.uploadProof}</span>
              <input type="file" accept="image/*" hidden onChange={handlePhotoUpload} />
            </label>
            {proofPhotoUri && (
              <img
                src={proofPhotoUri}
                alt="Proof"
                style={{
                  width: '100%',
                  maxHeight: '140px',
                  objectFit: 'cover',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--paper-border)',
                }}
              />
            )}
          </div>
        )}

        <label className="field-label">
          <span>{t.managerGate.managerPinLabel}</span>
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            className="field-input tabular-nums"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            placeholder="••••"
            autoComplete="off"
          />
        </label>

        {error && (
          <div className="wash-pill wash-rose" role="alert">
            {error}
          </div>
        )}

        <div style={{ display: 'flex', gap: '10px' }}>
          <button type="button" className="tap-btn" style={{ flex: 1 }} onClick={onClose}>
            {t.sell.cancel}
          </button>
          <button
            type="submit"
            className="tap-btn tap-btn-primary"
            style={{
              flex: 2,
              background: mode === 'void' ? 'var(--wash-rose-ink)' : 'var(--wash-matcha-ink)',
              borderColor: mode === 'void' ? 'var(--wash-rose-ink)' : 'var(--wash-matcha-ink)',
            }}
            disabled={busy || pin.length < 4}
          >
            {t.managerGate.confirm}
          </button>
        </div>
      </form>
    </div>
  );
}
