import { useEffect, useState } from 'react';
import { Sparkles, Wifi, WifiOff, Database, ShieldCheck } from 'lucide-react';
import type { Cat, Store } from '@meo/shared';
import { db } from './db/database.ts';
import { getPendingOutboxCount } from './db/repositories/outbox.ts';
import { seedDatabaseIfEmpty, type SeedResult } from './db/seed.ts';
import { useI18n } from './i18n/I18nContext.tsx';

interface ShellState {
  ready: boolean;
  store: Store | null;
  seed: SeedResult | null;
  cats: Cat[];
  pendingSync: number;
}

export function App() {
  const { locale, setLocale, t } = useI18n();
  const [online, setOnline] = useState<boolean>(() => globalThis.navigator?.onLine ?? true);
  const [state, setState] = useState<ShellState>({
    ready: false,
    store: null,
    seed: null,
    cats: [],
    pendingSync: 0,
  });

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const seed = await seedDatabaseIfEmpty(db);
      const [store, cats, pendingSync] = await Promise.all([
        db.stores.toCollection().first(),
        db.cats.toArray(),
        getPendingOutboxCount(db),
      ]);
      if (active) {
        setState({
          ready: true,
          store: store ?? null,
          seed,
          cats,
          pendingSync,
        });
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const statusWashClass = (status: Cat['status']) => {
    if (status === 'on_floor') return 'wash-matcha';
    if (status === 'resting') return 'wash-lavender';
    return 'wash-rose';
  };

  const tierWashClass = (tier: Cat['tier']) => {
    if (tier === 'vip') return 'wash-peach';
    if (tier === 'kitten') return 'wash-espresso';
    return 'wash-matcha';
  };

  return (
    <main className="shell-container">
      {/* Top Status & Language Bar */}
      <header className="shell-topbar">
        <div className="shell-badges">
          <span className="wash-pill wash-matcha">
            <ShieldCheck size={15} />
            {t.app.phaseBadge}
          </span>
          {state.store?.is_demo && (
            <span className="wash-pill wash-peach">{t.app.demoBadge}</span>
          )}
          <span className={`wash-pill ${online ? 'wash-espresso' : 'wash-lavender'}`}>
            {online ? <Wifi size={15} /> : <WifiOff size={15} />}
            {online ? t.app.onlineMode : t.app.offlineMode}
          </span>
        </div>

        <div className="lang-switch" role="group" aria-label="Language">
          <button
            type="button"
            aria-pressed={locale === 'vi'}
            onClick={() => setLocale('vi')}
          >
            {t.lang.vi}
          </button>
          <button
            type="button"
            aria-pressed={locale === 'en'}
            onClick={() => setLocale('en')}
          >
            {t.lang.en}
          </button>
        </div>
      </header>

      {/* Hero Watercolor Card */}
      <section className="paper-card hero-card">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <span className="wash-pill wash-matcha" style={{ alignSelf: 'flex-start' }}>
            <Database size={14} />
            {state.ready ? t.app.localDbReady : t.app.loading}
          </span>
          <h1 style={{ fontSize: 'clamp(1.75rem, 3.5vw, 2.35rem)', lineHeight: 1.2 }}>
            {state.store?.name ?? 'Mèo Mây Café'}
          </h1>
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: '1rem' }}>
            {state.store
              ? locale === 'vi'
                ? state.store.tagline_vi
                : state.store.tagline_en
              : t.shell.heroTitle}
          </p>
          <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
            {t.shell.heroSubtitle}
          </p>
        </div>

        <div className="hero-mascot-wrap">
          <img
            src="/art/mascot-coffee-cat.jpg"
            alt={state.store?.name ?? 'Mèo Mây Café'}
            className="watercolor-art"
          />
        </div>
      </section>

      {/* Local IndexedDB Seed Summary */}
      {state.seed && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h2 style={{ fontSize: '1.15rem', color: 'var(--ink-secondary)' }}>
            {t.shell.statsHeading}
          </h2>
          <div className="stats-grid">
            <div className="paper-card stat-tile">
              <span className="stat-value tabular-nums">{state.seed.counts.categories}</span>
              <span className="stat-label">{t.shell.categories}</span>
            </div>
            <div className="paper-card stat-tile">
              <span className="stat-value tabular-nums">{state.seed.counts.items}</span>
              <span className="stat-label">{t.shell.menuItems}</span>
            </div>
            <div className="paper-card stat-tile">
              <span className="stat-value tabular-nums">{state.seed.counts.tables}</span>
              <span className="stat-label">{t.shell.tables}</span>
            </div>
            <div className="paper-card stat-tile">
              <span className="stat-value tabular-nums">{state.seed.counts.cats}</span>
              <span className="stat-label">{t.shell.cats}</span>
            </div>
            <div className="paper-card stat-tile">
              <span className="stat-value tabular-nums">{state.seed.counts.users}</span>
              <span className="stat-label">{t.shell.staff}</span>
            </div>
            <div className="paper-card stat-tile">
              <span className="stat-value tabular-nums">{state.pendingSync}</span>
              <span className="stat-label">{t.shell.pendingSync}</span>
            </div>
          </div>
        </section>
      )}

      {/* Watercolor Cat Roster Preview */}
      {state.cats.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h2 style={{ fontSize: '1.15rem', color: 'var(--ink-secondary)' }}>
            {t.shell.catsPreviewHeading}
          </h2>
          <div className="cats-grid">
            {state.cats.map((cat) => (
              <article key={cat.id} className="paper-card cat-preview-card">
                <div className="cat-avatar-frame">
                  <img
                    src={cat.photo_uri ?? '/art/mascot-coffee-cat.jpg'}
                    alt={cat.name}
                    className="watercolor-art"
                  />
                </div>
                <strong className="font-display" style={{ fontSize: '1.05rem' }}>
                  {cat.name}
                </strong>
                <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                  {cat.breed}
                </span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', justifyContent: 'center' }}>
                  <span className={`wash-pill ${tierWashClass(cat.tier)}`}>
                    {t.catTier[cat.tier]}
                  </span>
                  <span className={`wash-pill ${statusWashClass(cat.status)}`}>
                    {t.catStatus[cat.status]}
                  </span>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Mystery Cat Gacha Teaser + Roadmap */}
      <section className="paper-card gacha-banner">
        <img
          src="/art/gacha-capsule-cat.jpg"
          alt={t.shell.gachaTeaserTitle}
          className="watercolor-art"
        />
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Sparkles size={18} color="var(--wash-lavender-ink)" />
            <h3 style={{ fontSize: '1.1rem' }}>{t.shell.gachaTeaserTitle}</h3>
          </div>
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: '0.92rem' }}>
            {t.shell.gachaTeaserBody}
          </p>
          <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.84rem' }}>
            {t.shell.nextPhaseNote}
          </p>
        </div>
      </section>
    </main>
  );
}
