import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Clock,
  QrCode,
  ShieldAlert,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import {
  VIETNAM_BANKS,
  buildVietQrImageUrl,
  formatVnd,
  generateMemoCode,
  generateUlid,
  nowUtcIso,
  type Payment,
  type Store,
} from '@meo/shared';
import { db } from '../db/database.ts';
import {
  applyAutoConfirmedQrPaymentLocal,
  createPendingQrPaymentLocal,
  manualConfirmQrPaymentLocal,
  markQrPaymentNeedsReviewLocal,
  saveLocalBankEvent,
} from '../db/repositories/paymentRepo.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
import { assetUrl } from '../utils/assetUrl.ts';
import {
  getApiBaseUrl,
  notifyServerManualConfirm,
  pollServerPayment,
  registerServerQrPayment,
  simulateServerBankWebhook,
} from '../utils/apiClient.ts';
import { ManagerPinModal } from './ManagerPinModal.tsx';

interface CashPaymentModalProps {
  store: Store;
  totalVnd: number;
  tableLabel: string;
  shiftId?: string | null;
  onEnsureOpenOrder: () => Promise<string>;
  onClose: () => void;
  onConfirmCash: (tenderedVnd: number) => Promise<void>;
  onQrPaymentConfirmed: (message: string) => Promise<void> | void;
}

const QUICK_DENOMS = [50_000, 100_000, 200_000, 500_000];

export function CashPaymentModal({
  store,
  totalVnd,
  tableLabel,
  shiftId,
  onEnsureOpenOrder,
  onClose,
  onConfirmCash,
  onQrPaymentConfirmed,
}: CashPaymentModalProps) {
  const { locale, t } = useI18n();
  const [methodTab, setMethodTab] = useState<'cash' | 'qr'>('cash');
  const [tendered, setTendered] = useState<number>(totalVnd);
  const [busy, setBusy] = useState(false);

  // VietQR state
  const [qrPayment, setQrPayment] = useState<Payment | null>(null);
  const [qrUrl, setQrUrl] = useState<string>('');
  const [serverConnected, setServerConnected] = useState<boolean>(false);
  const [qrLoading, setQrLoading] = useState(false);
  const [showManualModal, setShowManualModal] = useState(false);
  const [simNotice, setSimNotice] = useState<string | null>(null);
  const initializedQrRef = useRef(false);

  const changeVnd = tendered - totalVnd;
  const canConfirmCash = tendered >= totalVnd && !busy;
  const bankInfo = VIETNAM_BANKS.find((b) => b.bin === store.bank_bin);

  const handleConfirmCash = async () => {
    if (!canConfirmCash) return;
    setBusy(true);
    try {
      await onConfirmCash(tendered);
    } finally {
      setBusy(false);
    }
  };

  // Start VietQR flow lazily when user taps the VietQR tab
  const startQrFlow = useCallback(async () => {
    if (initializedQrRef.current || qrLoading) return;
    initializedQrRef.current = true;
    setQrLoading(true);
    try {
      const orderId = await onEnsureOpenOrder();
      const memoCode = generateMemoCode('ORD');
      const localPayment = await createPendingQrPaymentLocal(db, {
        orderId,
        shiftId: shiftId ?? null,
        amountVnd: totalVnd,
        memoCode,
      });

      const fallbackUrl = buildVietQrImageUrl({
        bankBin: store.bank_bin || '970422',
        accountNo: store.bank_account_no || '0000123456789',
        accountName: store.bank_account_name || store.name,
        amountVnd: totalVnd,
        memoCode,
      });

      setQrPayment(localPayment);
      setQrUrl(fallbackUrl);

      const serverRes = await registerServerQrPayment({
        id: localPayment.id,
        order_id: orderId,
        shift_id: shiftId ?? null,
        amount_vnd: totalVnd,
        memo_code: memoCode,
        bank_bin: store.bank_bin || '970422',
        bank_account_no: store.bank_account_no || '0000123456789',
        bank_account_name: store.bank_account_name || store.name,
      });

      if (serverRes?.ok) {
        setServerConnected(true);
        setQrUrl(serverRes.qrUrl);
      } else {
        setServerConnected(false);
      }
    } finally {
      setQrLoading(false);
    }
  }, [onEnsureOpenOrder, qrLoading, shiftId, store, totalVnd]);

  useEffect(() => {
    if (methodTab === 'qr' && !initializedQrRef.current) {
      void startQrFlow();
    }
  }, [methodTab, startQrFlow]);

  // Apply remote payment status updates cleanly to local IndexedDB
  const syncRemoteStatus = useCallback(
    async (remote: Payment) => {
      if (!qrPayment || remote.status === qrPayment.status) return;
      if (remote.status === 'confirmed' && remote.confirm_source === 'auto') {
        const { payment } = await applyAutoConfirmedQrPaymentLocal(db, {
          paymentId: qrPayment.id,
          confirmedAt: remote.confirmed_at ?? undefined,
        });
        setQrPayment(payment);
      } else if (remote.status === 'needs_review') {
        const updated = await markQrPaymentNeedsReviewLocal(db, {
          paymentId: qrPayment.id,
        });
        setQrPayment(updated);
      }
    },
    [qrPayment],
  );

  // SSE subscription + 5s polling fallback while QR payment is pending
  useEffect(() => {
    if (!qrPayment || qrPayment.status !== 'pending' || !serverConnected) return;

    let closed = false;
    let eventSource: EventSource | null = null;
    try {
      eventSource = new EventSource(
        `${getApiBaseUrl()}/api/payments/${encodeURIComponent(qrPayment.id)}/events`,
      );
      eventSource.addEventListener('payment', (ev) => {
        if (closed) return;
        try {
          const remote = JSON.parse((ev as MessageEvent).data) as Payment;
          void syncRemoteStatus(remote);
        } catch {
          // Ignore malformed event
        }
      });
    } catch {
      // Fallback solely to 5s polling below
    }

    const pollTimer = window.setInterval(async () => {
      if (closed) return;
      const remote = await pollServerPayment(qrPayment.id);
      if (remote) {
        void syncRemoteStatus(remote);
      }
    }, 5000);

    return () => {
      closed = true;
      eventSource?.close();
      window.clearInterval(pollTimer);
    };
  }, [qrPayment, serverConnected, syncRemoteStatus]);

  // Built-in Demo Webhook Simulator (works both with Fastify server AND standalone offline!)
  const handleSimulate = async (mode: 'exact' | 'wrong_amount' | 'unmatched') => {
    if (!qrPayment) return;
    setSimNotice(null);

    if (serverConnected) {
      const res = await simulateServerBankWebhook({ payment_id: qrPayment.id, mode });
      if (res?.ok) {
        const refreshed = await pollServerPayment(qrPayment.id);
        if (refreshed) await syncRemoteStatus(refreshed);
        if (mode === 'unmatched') {
          setSimNotice(t.bankReview.statusUnmatched);
        }
        return;
      }
    }

    // Standalone offline fallback simulation so Demo Mode works even without running server
    const now = nowUtcIso();
    if (mode === 'exact') {
      const { payment } = await applyAutoConfirmedQrPaymentLocal(db, {
        paymentId: qrPayment.id,
        confirmedAt: now,
      });
      await saveLocalBankEvent(db, {
        id: generateUlid(),
        provider: 'demo',
        provider_txn_id: `DEMO-${generateUlid()}`,
        amount_vnd: qrPayment.amount_vnd,
        memo_raw: `DEMO ${qrPayment.memo_code ?? ''}`,
        received_at: now,
        payload_json: JSON.stringify({ mode: 'exact', offlineDemo: true }),
        matched_payment_id: qrPayment.id,
        match_status: 'matched',
      });
      setQrPayment(payment);
    } else if (mode === 'wrong_amount') {
      const shortAmt = Math.max(1000, qrPayment.amount_vnd - 5000);
      const updated = await markQrPaymentNeedsReviewLocal(db, {
        paymentId: qrPayment.id,
        bankEvent: {
          id: generateUlid(),
          provider: 'demo',
          provider_txn_id: `DEMO-${generateUlid()}`,
          amount_vnd: shortAmt,
          memo_raw: `DEMO ${qrPayment.memo_code ?? ''}`,
          received_at: now,
          payload_json: JSON.stringify({ mode: 'wrong_amount', offlineDemo: true }),
          matched_payment_id: qrPayment.id,
          match_status: 'amount_mismatch',
        },
      });
      setQrPayment(updated);
    } else {
      await saveLocalBankEvent(db, {
        id: generateUlid(),
        provider: 'demo',
        provider_txn_id: `DEMO-${generateUlid()}`,
        amount_vnd: qrPayment.amount_vnd,
        memo_raw: `DEMO UNKNOWN-${generateUlid().slice(-5)}`,
        received_at: now,
        payload_json: JSON.stringify({ mode: 'unmatched', offlineDemo: true }),
        matched_payment_id: null,
        match_status: 'unmatched',
      });
      setSimNotice(t.bankReview.statusUnmatched);
    }
  };

  const showDemoSimulator = store.is_demo || store.webhook_provider === 'demo';
  const isPaid = qrPayment?.status === 'confirmed';
  const isNeedsReview = qrPayment?.status === 'needs_review';

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-sheet">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 style={{ fontSize: '1.22rem' }}>{t.cash.title}</h2>
            <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>{tableLabel}</span>
          </div>
          <button
            type="button"
            className="qty-btn"
            aria-label={t.sell.cancel}
            onClick={() => (isPaid ? void onQrPaymentConfirmed(t.cash.qrPaid) : onClose())}
          >
            <X size={18} />
          </button>
        </div>

        {/* Method Tabs: Cash | VietQR */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
          <button
            type="button"
            className="tap-btn"
            style={{
              background: methodTab === 'cash' ? 'var(--wash-matcha-bg)' : 'var(--paper-canvas)',
              borderColor: methodTab === 'cash' ? 'var(--wash-matcha-ink)' : 'var(--paper-border-strong)',
              color: methodTab === 'cash' ? 'var(--wash-matcha-ink)' : 'var(--ink-primary)',
              fontSize: '0.86rem',
            }}
            onClick={() => setMethodTab('cash')}
          >
            <Banknote size={18} />
            <span>{t.cash.tabCash}</span>
          </button>
          <button
            type="button"
            className="tap-btn"
            style={{
              background: methodTab === 'qr' ? 'var(--wash-lavender-bg)' : 'var(--paper-canvas)',
              borderColor: methodTab === 'qr' ? 'var(--wash-lavender-ink)' : 'var(--paper-border-strong)',
              color: methodTab === 'qr' ? 'var(--wash-lavender-ink)' : 'var(--ink-primary)',
              fontSize: '0.86rem',
            }}
            onClick={() => setMethodTab('qr')}
          >
            <QrCode size={18} />
            <span>{t.cash.tabQr}</span>
          </button>
        </div>

        {methodTab === 'cash' ? (
          <>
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
              <strong className="font-display tabular-nums" style={{ fontSize: '1.9rem' }}>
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
                  borderColor:
                    tendered === totalVnd ? 'var(--wash-matcha-ink)' : 'var(--paper-border-strong)',
                  color: tendered === totalVnd ? 'var(--wash-matcha-ink)' : 'var(--ink-primary)',
                  fontSize: '0.82rem',
                  padding: '8px 6px',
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
                    borderColor:
                      tendered === bill ? 'var(--wash-matcha-ink)' : 'var(--paper-border-strong)',
                    fontSize: '0.82rem',
                    padding: '8px 6px',
                  }}
                  onClick={() => setTendered(bill)}
                >
                  {bill / 1000}k
                </button>
              ))}
              <button
                type="button"
                className="tap-btn tabular-nums"
                style={{ fontSize: '0.82rem', padding: '8px 6px' }}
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

            <div
              className={`wash-pill ${changeVnd >= 0 ? 'wash-matcha' : 'wash-rose'}`}
              style={{ justifyContent: 'space-between', padding: '12px 16px', fontSize: '0.94rem' }}
            >
              <span>{changeVnd >= 0 ? t.cash.changeDue : t.cash.insufficient}</span>
              <strong className="tabular-nums">{formatVnd(Math.abs(changeVnd), locale)}</strong>
            </div>

            <button
              type="button"
              className="tap-btn tap-btn-primary"
              disabled={!canConfirmCash}
              onClick={handleConfirmCash}
            >
              <Banknote size={20} />
              <span>{t.cash.confirmPay}</span>
            </button>
          </>
        ) : (
          /* S3 — Dynamic VietQR Auto-Confirm Screen */
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', alignItems: 'center' }}>
            <strong className="font-display tabular-nums" style={{ fontSize: '1.8rem' }}>
              {formatVnd(totalVnd, locale)}
            </strong>

            {/* Status Pill: Waiting -> Paid / Needs Review */}
            {isPaid ? (
              <div
                className="wash-pill wash-matcha"
                style={{ padding: '10px 18px', fontSize: '0.95rem', width: '100%', justifyContent: 'center' }}
              >
                <CheckCircle2 size={18} />
                <span>{t.cash.qrPaid}</span>
              </div>
            ) : isNeedsReview ? (
              <div
                className="wash-pill wash-rose"
                style={{ padding: '10px 16px', fontSize: '0.86rem', width: '100%', justifyContent: 'center' }}
              >
                <AlertTriangle size={17} />
                <span>{t.cash.qrNeedsReview}</span>
              </div>
            ) : (
              <div
                className="wash-pill wash-peach"
                style={{ padding: '9px 16px', fontSize: '0.88rem', width: '100%', justifyContent: 'center' }}
              >
                <Clock size={16} />
                <span>{t.cash.qrWaiting}</span>
              </div>
            )}

            {/* QR Image OR Paid Celebration Cat */}
            {isPaid ? (
              <div
                className="paper-card"
                style={{
                  padding: '16px',
                  width: '100%',
                  background: 'var(--paper-canvas)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <img
                  src={assetUrl('/art/mascot-coffee-cat.jpg')}
                  alt={t.cash.qrPaid}
                  className="watercolor-art"
                  style={{ width: '160px', height: '160px', borderRadius: 'var(--radius-md)' }}
                />
                <button
                  type="button"
                  className="tap-btn tap-btn-primary"
                  style={{ width: '100%' }}
                  onClick={() => void onQrPaymentConfirmed(t.cash.qrPaid)}
                >
                  <CheckCircle2 size={18} />
                  <span>{t.cash.doneClose}</span>
                </button>
              </div>
            ) : (
              <>
                <div
                  className="paper-card"
                  style={{
                    padding: '12px',
                    background: '#ffffff',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '8px',
                    width: '100%',
                  }}
                >
                  {qrUrl ? (
                    <img
                      src={qrUrl}
                      alt="VietQR"
                      style={{
                        width: '100%',
                        maxWidth: '230px',
                        aspectRatio: '1 / 1',
                        objectFit: 'contain',
                        borderRadius: 'var(--radius-sm)',
                      }}
                    />
                  ) : (
                    <div style={{ padding: '40px 12px', color: 'var(--ink-muted)' }}>...</div>
                  )}

                  <div style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)', textAlign: 'center' }}>
                    <strong>{bankInfo?.shortName ?? store.bank_bin}</strong> · {store.bank_account_no}
                  </div>
                  <div className="wash-pill wash-espresso tabular-nums" style={{ fontSize: '0.88rem' }}>
                    {t.cash.qrMemoLabel}: <strong>{qrPayment?.memo_code ?? '...'}</strong>
                  </div>
                </div>

                <p
                  style={{
                    margin: 0,
                    fontSize: '0.76rem',
                    color: 'var(--ink-muted)',
                    textAlign: 'center',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  {!serverConnected && <WifiOff size={14} />}
                  <span>{serverConnected ? t.cash.qrAutoHint : t.cash.qrOfflineHint}</span>
                </p>

                {/* Built-in Demo Webhook Simulator */}
                {showDemoSimulator && qrPayment && (
                  <div
                    style={{
                      width: '100%',
                      padding: '10px',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--wash-lavender-bg)',
                      border: '1px solid var(--wash-lavender-border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontSize: '0.76rem',
                        fontWeight: 700,
                        color: 'var(--wash-lavender-ink)',
                      }}
                    >
                      <Sparkles size={14} />
                      <span>{t.cash.demoSimTitle}</span>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                      <button
                        type="button"
                        className="tap-btn"
                        style={{ flex: '1 1 110px', minHeight: '40px', fontSize: '0.74rem', padding: '6px 8px' }}
                        onClick={() => void handleSimulate('exact')}
                      >
                        {t.cash.simExact}
                      </button>
                      <button
                        type="button"
                        className="tap-btn"
                        style={{ flex: '1 1 110px', minHeight: '40px', fontSize: '0.74rem', padding: '6px 8px' }}
                        onClick={() => void handleSimulate('wrong_amount')}
                      >
                        {t.cash.simWrong}
                      </button>
                      <button
                        type="button"
                        className="tap-btn"
                        style={{ flex: '1 1 110px', minHeight: '40px', fontSize: '0.74rem', padding: '6px 8px' }}
                        onClick={() => void handleSimulate('unmatched')}
                      >
                        {t.cash.simUnknown}
                      </button>
                    </div>
                    {simNotice && (
                      <span style={{ fontSize: '0.74rem', color: 'var(--wash-peach-ink)', fontWeight: 600 }}>
                        {simNotice}
                      </span>
                    )}
                  </div>
                )}

                {/* Manual Confirm (Manager PIN + Reason + Optional Photo) */}
                <button
                  type="button"
                  className="tap-btn"
                  style={{ width: '100%', flexDirection: 'column', gap: '2px', padding: '8px 14px' }}
                  disabled={!qrPayment}
                  onClick={() => setShowManualModal(true)}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <ShieldAlert size={16} />
                    {t.cash.manualConfirmBtn}
                  </span>
                  <span style={{ fontSize: '0.7rem', color: 'var(--ink-muted)', fontWeight: 500 }}>
                    {t.cash.manualConfirmSub}
                  </span>
                </button>
              </>
            )}
          </div>
        )}

        {/* Manager PIN Manual Confirmation Gate */}
        {showManualModal && qrPayment && (
          <ManagerPinModal
            mode="manual_confirm"
            storeId={store.id}
            onClose={() => setShowManualModal(false)}
            onAuthorized={async ({ manager, reason, proofPhotoUri }) => {
              const { payment } = await manualConfirmQrPaymentLocal(db, {
                paymentId: qrPayment.id,
                storeId: store.id,
                managerId: manager.id,
                reason,
                proofPhotoUri,
              });
              if (serverConnected) {
                await notifyServerManualConfirm({
                  paymentId: qrPayment.id,
                  confirmedBy: manager.id,
                  reason,
                  proofPhotoUri,
                });
              }
              setShowManualModal(false);
              setQrPayment(payment);
            }}
          />
        )}
      </div>
    </div>
  );
}
