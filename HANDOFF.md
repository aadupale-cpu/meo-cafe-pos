# Mèo Mây Café POS — Complete Project Handoff (All Phases 1A–4 Delivered)

> **Project Path**: `/storage/emulated/0/prj/meo-cafe-pos`
> **GitHub Repo**: `https://github.com/aadupale-cpu/meo-cafe-pos`
> **Live GitHub Pages Preview**: `https://aadupale-cpu.github.io/meo-cafe-pos/` (supports offline PWA install + local self-hosting via default `base: '/'`)
> **Status**: **ALL PLANNED PHASES COMPLETE (1A, 1B, 2, 1C, 3, 4)** ✅
> **Reference Blueprint**: `docs/BLUEPRINT.md` · **Project Rules**: `AGENTS.md`

---

## 1. Locked Product & Design Decisions

1. **White-Label Demo + Client Customization**:
   - Generic open-source (MIT) offline-first Cat Cafe POS + Cat Companion PWA for Vietnam (`vi` default, `en` toggle; zero hard-coded UI strings).
   - Ships with a pre-seeded **Demo Profile** (**Mèo Mây Café** — 5 categories, 18 menu items/passes, 6 dining tables, 6 tiered watercolor cats, opening stock & recipes) customizable directly by clients (local photo uploads compressed ≤ 800 px, editable branding/descriptions/pricing/cat tiers/welfare & overtime limits, and guided client VietQR/SePay webhook setup).
2. **Visual System — Kyoto Matcha & Paper Studio**:
   - **Fonts**: `--font-display`: `'Century Gothic', 'Questrial', 'Mulish', 'Avant Garde', sans-serif`; `--font-sans`: `'Verdana', 'Geneva', 'DejaVu Sans', sans-serif`; `.tabular-nums` for VND currency and timers.
   - **Palette**: Warm cold-press watercolor paper (`#FAF7F2`), elevated ivory cards (`#FFFDF9`), crisp espresso ink (`#2B2623`), semantic watercolor washes (`matcha`, `peach`, `lavender`, `espresso`, `rose`).
   - **Mobile-First Zero-Zoom Invariants**: Verified 360px portrait phone layout with zero horizontal overflow (`minmax(0, 1fr)`, `min-width: 0`, `width: 100%` on inputs/selects, compact 6-tab bottom nav with floating badge dots).
   - **Custom Watercolor Art (`apps/web/public/art/`)**: 8 bespoke copyright-free Japanese watercolor illustrations blended with `.watercolor-art { mix-blend-mode: multiply; }`.
3. **Engineering & Termux Runtime Invariants**:
   - `.npmrc` (`bin-links=false`), root hoisted `node_modules`, WASM `esbuild`/`rollup` overrides, `--configLoader native` for Vite/Vitest, Node 24 built-in `node:sqlite` (`SqliteServerDb`) with PostgreSQL-compatible DDL.
   - Integer VND only, ISO 8601 UTC storage (`Asia/Ho_Chi_Minh` display), client-generated ULIDs, order-line snapshots, append-only ledgers (`audit_log`, `bank_event`, `stock_movement`, `loyalty_ledger`), void-with-reason (no hard deletes), atomic Dexie `rw` transactions writing data + `sync_outbox`.
   - Dexie dining tables store is named `dining_tables` (avoiding `Dexie.prototype.tables`).

---

## 2. Complete Feature & File Inventory

### Phase 1A — Foundation, Data Layer & PWA Shell
- `packages/shared/src/`: 26+ Zod entity schemas, monotonic ULIDs, VietQR memo normalizer & SePay/Demo adapters, Vietnam Napas BIN list, VND/`Asia/Ho_Chi_Minh` formatters, derived session timer, native WebCrypto `PBKDF2-SHA256` PIN hashing, Demo Cat Cafe seed bundle.
- `apps/web/public/`: `manifest.webmanifest`, offline Service Worker (`sw.js`), 8 custom watercolor `.jpg` illustrations, auto-emitted `dist/precache-manifest.json`.
- `apps/web/src/db/`: `database.ts`, `seed.ts`, `repositories/{outbox,orderRepo,catRepo,catalogRepo,authRepo,shiftRepo,welfareRepo,paymentRepo,sessionRepo,loyaltyRepo,stockRepo,reportRepo}.ts`.

### Phase 1B — Offline Cash POS, Auth, Shifts, CSV & Customizer
- `PinSignInScreen.tsx` (Demo PINs: Staff `1234`, Manager `5678`, Owner `9999`, persisted 5-attempt/60s lockout, configurable idle sign-out).
- `SellScreen.tsx`, `ModifierModal.tsx`, `TablesScreen.tsx`, `ManagerPinModal.tsx` (void/discount/manual-confirm gate + `audit_log`), `ShiftsOrdersScreen.tsx` (shift clock-in/out, cash drawer reconciliation, UTF-8 BOM CSV export via `csvExport.ts`), `CustomizeScreen.tsx` (branding, ≤ 800 px `imageCompress.ts`, menu editor, Demo Reset).

### Phase 2 — Cat Roster, Tiers, Welfare & Mystery Cat Gacha
- `CatsScreen.tsx`, `CatProfileModal.tsx`, `CatGachaModal.tsx`, `WelfareScreen.tsx`: instant 1-tap `on_floor / resting / off` (no confirmation), customizable cat tiers & surcharges, live floor-time bars, rest countdown timers, vaccine due alerts, cat shift planner, and welfare-safe **Mystery Cat Gacha**.

### Phase 1C — VietQR Auto-Confirm, Bank Webhooks & Guided Setup Wizard
- `apps/server/src/{app.ts,index.ts,db/adapter.ts,db/schema.sql}`: Fastify API + `POST /webhooks/bank` (SePay auth, idempotent `UNIQUE(provider, provider_txn_id)`, normalized memo + exact VND matching, `needs_review` on mismatch, `unmatched` log), SSE real-time push (`/api/payments/:id/events`) + 5s polling fallback, built-in Dev Webhook Simulator.
- Unified Cash + VietQR Checkout in `CashPaymentModal.tsx`, Manager Bank Review Queue in `ShiftsOrdersScreen.tsx`, and Guided 4-step Client VietQR & SePay Setup Wizard in `CustomizeScreen.tsx`.

### Phase 3 — Timed Companion Sessions, Packages & Treats
- `PackagePickerModal.tsx` (S8) & `SessionsPanel.tsx` (S6): 30/60/90 min packages + optional bundled drink + welfare-eligible cat or Gacha roll + approved treats capped by session & cat daily limits; live timestamp-derived clock surviving pause/reload/offline; 5-min warning pill; welfare-checked mid-session cat swap (`companion_session_cats`); configurable overtime billing (`per_block` or `flat`); unified Cash + VietQR checkout.

### Phase 4 — Opt-In Loyalty, Recipes/Stock & Owner Dashboard (S4)
- `CustomerLookupBar.tsx` & `LoyaltyPanel.tsx`: optional opt-in phone lookup (`consent_at`), append-only points + session stamps ledger, favorite cat badge shown at session start, portable JSON data export, and customer anonymization preserving ledger rows & totals.
- `StockRecipesPanel.tsx` & `stockRepo.ts`: opening inventory, ingredient unit costs & reorder levels, recipe links, automatic `stock_movement (reason=sale)` deduction on every paid Cash or QR sale, live offline/online low-stock alerts.
- `OwnerDashboardPanel.tsx` (S4) & `reportRepo.ts`: Today/All-Time KPIs, 24-hour sales bar chart (`Asia/Ho_Chi_Minh`), top selling items, sessions per cat, exact ingredient cost & gross margin per item, cash counted vs. expected variance (Δ), and low-stock list.

---

## 3. Run & Test Commands

```bash
cd /storage/emulated/0/prj/meo-cafe-pos

npm run typecheck     # Type-check packages/shared, apps/web, apps/server
npm test              # Run all Vitest suites (32 tests across 9 suites)
npm run build:web     # Production PWA build + dist/precache-manifest.json
npm run preview:web   # Preview built PWA on 0.0.0.0:4173
npm run dev:server    # Fastify webhook & SSE API server on 0.0.0.0:3001
```

---

## 4. Suggested Next Enhancements (Optional Post-MVP Polish)

If you want to take this even further into production deployment for a real cafe client:
1. **Production PostgreSQL Adapter & Cloud Deploy**: Add a `PostgresServerDb` implementation in `apps/server/src/db/postgres.ts` (`pg` driver running the existing `schema.sql`), add `sync_outbox` background push worker (`POST /api/sync/push`), and deploy behind HTTPS (Railway / Fly.io / VPS + Caddy) for live SePay webhooks.
2. **Bluetooth Thermal Receipt Printer (ESC/POS)** & **Kitchen/Barista Ticket Display** for multi-device counter + kitchen setups.
3. **Code-Splitting**: Lazy-load Owner Dashboard, Customizer, and Modals via `React.lazy()` to trim the main JS bundle under 300 KB.
