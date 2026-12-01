import { useEffect, useState } from 'react';
import { Delete, KeyRound, Lock } from 'lucide-react';
import { DEMO_CREDENTIALS, type Store, type User } from '@meo/shared';
import { db } from '../db/database.ts';
import {
  getUserLockoutRemainingSec,
  verifyUserPinWithLockout,
} from '../db/repositories/authRepo.ts';
import { useI18n } from '../i18n/I18nContext.tsx';
import { assetUrl } from '../utils/assetUrl.ts';

interface PinSignInScreenProps {
  store: Store;
  users: User[];
  idleNotice?: boolean;
  onSignedIn: (user: User) => void;
}

export function PinSignInScreen({
  store,
  users,
  idleNotice,
  onSignedIn,
}: PinSignInScreenProps) {
  const { locale, setLocale, t } = useI18n();
  // Default to first active staff member so a new staff user can sign in with just 4 PIN taps
  const defaultUser =
    users.find((u) => u.role === 'staff' && u.active) ?? users.find((u) => u.active) ?? users[0];

  const [selectedUserId, setSelectedUserId] = useState<string>(defaultUser?.id ?? '');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lockSec, setLockSec] = useState(0);

  useEffect(() => {
    if (!selectedUserId) return;
    let active = true;
    const syncLock = async () => {
      const rem = await getUserLockoutRemainingSec(db, selectedUserId);
      if (active) setLockSec(rem);
    };
    syncLock();
    const timer = window.setInterval(syncLock, 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [selectedUserId]);

  const submitPin = async (candidatePin: string) => {
    if (!selectedUserId || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const result = await verifyUserPinWithLockout(db, {
        userId: selectedUserId,
        pin: candidatePin,
      });
      if (result.ok && result.user) {
        setPin('');
        onSignedIn(result.user);
        return;
      }
      setPin('');
      if (result.errorCode === 'LOCKED' && result.lockedUntil) {
        const rem = Math.max(1, Math.ceil((Date.parse(result.lockedUntil) - Date.now()) / 1000));
        setLockSec(rem);
        setErrorMsg(`${t.auth.lockedMessage} ${rem}${t.auth.seconds}`);
      } else {
        setErrorMsg(
          `${t.auth.invalidPin} ${result.remainingAttempts ?? 0} ${t.auth.attemptsLeft}`,
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDigit = (digit: string) => {
    if (busy || lockSec > 0 || pin.length >= 4) return;
    const next = pin + digit;
    setPin(next);
    setErrorMsg(null);
    if (next.length === 4) {
      void submitPin(next);
    }
  };

  const handleBackspace = () => {
    if (busy || pin.length === 0) return;
    setPin((prev) => prev.slice(0, -1));
  };

  const handleSelectUser = (userId: string) => {
    setSelectedUserId(userId);
    setPin('');
    setErrorMsg(null);
  };

  return (
    <main className="pin-screen">
      <section className="paper-card pin-card">
        <div className="pin-mascot">
          <img
            src={assetUrl(store.logo_uri)}
            alt={store.name}
            className="watercolor-art"
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <h1 style={{ fontSize: '1.55rem' }}>{store.name}</h1>
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ink-secondary)' }}>
            {t.auth.subtitle}
          </p>
        </div>

        {idleNotice && (
          <div className="wash-pill wash-peach" style={{ justifyContent: 'center' }}>
            {t.app.idleSignedOut}
          </div>
        )}

        {/* Demo PIN Quick Reference Banner (visible immediately above fold) */}
        <div
          className="wash-pill wash-peach tabular-nums"
          style={{
            justifyContent: 'center',
            flexWrap: 'wrap',
            padding: '8px 12px',
            fontSize: '0.76rem',
            lineHeight: 1.4,
            width: '100%',
          }}
        >
          <KeyRound size={14} />
          <span>{t.auth.demoHint}</span>
        </div>

        {/* Staff Chips */}
        <div className="staff-chips" role="group" aria-label={t.auth.title}>
          {users
            .filter((u) => u.active)
            .map((user) => {
              const demoPin = DEMO_CREDENTIALS.find((c) => c.role === user.role)?.demoPin;
              return (
                <button
                  key={user.id}
                  type="button"
                  className="staff-chip"
                  aria-pressed={selectedUserId === user.id}
                  onClick={() => handleSelectUser(user.id)}
                >
                  <span>{user.display_name}</span>
                  <span className="tabular-nums" style={{ fontSize: '0.72rem', opacity: 0.85 }}>
                    {t.roles[user.role]}
                    {demoPin ? ` · PIN ${demoPin}` : ''}
                  </span>
                </button>
              );
            })}
        </div>

        {/* PIN Dots */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'center' }}>
          <span style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)', fontWeight: 600 }}>
            {t.auth.enterPin}
          </span>
          <div className="pin-dots" aria-label="PIN progress">
            {[0, 1, 2, 3].map((idx) => (
              <span key={idx} className={`pin-dot ${idx < pin.length ? 'filled' : ''}`} />
            ))}
          </div>
        </div>

        {/* Lockout / Error Alert */}
        {lockSec > 0 ? (
          <div className="wash-pill wash-rose" role="alert">
            <Lock size={15} />
            <span>
              {t.auth.lockedMessage} {lockSec} {t.auth.seconds}
            </span>
          </div>
        ) : errorMsg ? (
          <div className="wash-pill wash-rose" role="alert">
            {errorMsg}
          </div>
        ) : null}

        {/* Numpad */}
        <div className="pin-pad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              className="pin-key tabular-nums"
              disabled={busy || lockSec > 0}
              onClick={() => handleDigit(digit)}
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            className="pin-key"
            style={{ fontSize: '0.85rem', fontFamily: 'var(--font-sans)' }}
            disabled={busy || pin.length === 0}
            onClick={() => setPin('')}
          >
            {t.auth.clear}
          </button>
          <button
            type="button"
            className="pin-key tabular-nums"
            disabled={busy || lockSec > 0}
            onClick={() => handleDigit('0')}
          >
            0
          </button>
          <button
            type="button"
            className="pin-key"
            aria-label="Backspace"
            disabled={busy || pin.length === 0}
            onClick={handleBackspace}
          >
            <Delete size={22} />
          </button>
        </div>

        {/* Language Toggle */}
        <div className="lang-switch" role="group" aria-label="Language">
          <button type="button" aria-pressed={locale === 'vi'} onClick={() => setLocale('vi')}>
            {t.lang.vi}
          </button>
          <button type="button" aria-pressed={locale === 'en'} onClick={() => setLocale('en')}>
            {t.lang.en}
          </button>
        </div>
      </section>
    </main>
  );
}
