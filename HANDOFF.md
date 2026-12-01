# Mèo Mây Café POS — Session Carry-Over Handoff

> **Project Path**: `/storage/emulated/0/prj/meo-cafe-pos`
> **Last Completed Phase**: **Phase 1B (Offline Cash POS, Staff PIN Auth, Shifts, CSV Export & Store/Menu Customizer)**
> **Next Phase**: **Phase 2 (Cat Roster, Profiles & Tiers, Shift Planner, Welfare Tracking & Mystery Cat Gacha)**
> **Reference Blueprint**: `docs/BLUEPRINT.md`

---

## 1. Locked Product & Design Decisions (Do Not Drift)

1. **White-Label Demo + Client Customization**:
   - Generic open-source (MIT) Cat Cafe POS + Cat Companion PWA for Vietnam (`vi` default, `en` toggle; zero hard-coded UI strings).
   - Ships with a pre-seeded **Demo Profile** (**Mèo Mây Café** — 5 categories, 18 items across coffee/tea/pastries/cafe food/cat sessions & treats, 6 tables, 6 tiered cats) that any client can customize (upload local photos compressed ≤ 800px, edit descriptions/pricing/branding, or plug in their own bank webhook with guided setup instructions in Phase 1C).
2. **Visual System — Kyoto Matcha & Paper Studio**:
   - **Fonts (Locked by User)**:
     - `--font-display`: `'Century Gothic', 'Questrial', 'Mulish', 'Avant Garde', sans-serif`
     - `--font-sans`: `'Verdana', 'Geneva', 'DejaVu Sans', sans-serif`
     - Always use `.tabular-nums` for VND currency and session timers.
   - **Palette**: Warm cold-press watercolor paper (`#FAF7F2`), elevated ivory cards (`#FFFDF9`), espresso ink (`#2B2623`), semantic watercolor washes (`matcha`, `peach`, `lavender`, `espresso`, `rose`).
   - **Art Assets (`apps/web/public/art/`)**: 8 bespoke copyright-free Japanese watercolor illustrations blended seamlessly with `.watercolor-art { mix-blend-mode: multiply; }`:
     - `mascot-coffee-cat.jpg`, `gacha-capsule-cat.jpg`
     - `cat-mochi.jpg`, `cat-matcha.jpg`, `cat-yuzu.jpg`, `cat-boba.jpg`, `cat-kuro.jpg`, `cat-banhmi.jpg`
   - **Ergonomics**: Tap targets ≥ 48px, mobile-first portrait + responsive tablet landscape split-screen.
3. **Architecture & Android/Termux Environment Rules**:
   - **No symlinks** on `/storage/emulated/0/`: `.npmrc` sets `bin-links=false`; root `package.json` uses WASM overrides (`esbuild-wasm`, `@rollup/wasm-node`) and runs Vite/Vitest with `--configLoader native`.
   - **Data Integrity**: Client-generated ULIDs, integer VND only, ISO 8601 UTC storage (`Asia/Ho_Chi_Minh` display), snapshots on order lines, append-only ledgers (`audit_log`, `bank_event`, `stock_movement`, `loyalty_ledger`), void-with-reason (never hard delete), every mutation wrapped in a single Dexie `rw` transaction that also inserts into `sync_outbox`.
   - **Note on Dexie table name**: Dining tables live in `db.dining_tables` (not `db.tables`, which is a reserved Dexie property).
   - **Local Backend**: `apps/server` uses Fastify 5 + Node 24's built-in `node:sqlite` (`SqliteServerDb`) for zero-config local dev/tests, with PostgreSQL-compatible DDL in `apps/server/src/db/schema.sql`.

---

## 2. What Is Built & Verified So Far

### Phase 1A — Foundation, Data Layer & PWA Shell
- `packages/shared/`: All 26+ Zod entity schemas, ULID + VietQR memo generator/normalizer, VND & `Asia/Ho_Chi_Minh` formatters, derived session timer, native WebCrypto `PBKDF2-SHA256` PIN hashing, and full Demo Cat Cafe seed bundle (`buildDemoCafeSeedBundle`).
- `apps/web/src/db/`: Dexie schema (`database.ts`), atomic outbox helper (`outbox.ts`), repositories (`orderRepo.ts`, `catRepo.ts`, `catalogRepo.ts`, `authRepo.ts`, `shiftRepo.ts`), idempotent seeder + Demo Reset (`seed.ts`).
- `apps/web/public/`: `manifest.webmanifest`, offline Service Worker (`sw.js`), auto-generated `dist/precache-manifest.json` via custom plugin in `vite.config.mjs`.
- `apps/server/`: Fastify `/health` endpoint + SQLite adapter + DDL baseline.

### Phase 1B — Offline Cash POS, Auth, Shifts, CSV & Customizer
- **PIN Sign-In (`PinSignInScreen.tsx`)**: Staff chip selector (defaults to Staff for ≤10-tap sale flow), auto-submitting 4-digit PIN pad, PBKDF2 offline verification, persisted 5-attempt/60s lockout in `db.auth_lockouts`, configurable idle auto-sign-out (`security.idle_signout_min`).
  - Demo PINs: Staff `1234` · Manager `5678` · Owner `9999`.
- **Responsive Sell Screen (`SellScreen.tsx`)**: Phone bottom-bar + expandable ticket sheet / Tablet side-by-side split screen; category tabs; 2-col (3-col wide) menu cards with descriptions & photos; 1-tap add; long-press or button for `ModifierModal` (Ice, Sugar, Add-ons + note); Hold Table order; Cash Checkout (`CashPaymentModal.tsx`) with quick VND chips (`Exact`, `50k`, `100k`, `200k`, `500k`) & live change calculation.
- **Tables (`TablesScreen.tsx`)**: Takeaway counter + dining tables with live open-ticket badges, 1-tap checkout, or Manager-PIN void.
- **Manager PIN Gate (`ManagerPinModal.tsx`)**: Strictly rejects staff PINs; accepts Manager/Owner PINs; requires reason; writes `audit_log` + `sync_outbox` for voids and discounts.
- **Shifts & Orders (`ShiftsOrdersScreen.tsx`)**: Clock-in with opening cash, petty cash in/out (`cash_movement`), live expected-vs-counted cash drawer reconciliation + variance (Δ), recent order list with void action, **UTF-8 BOM CSV export** (`csvExport.ts`) with exact required columns (`order_id,closed_at,table,staff,line_items,subtotal_vnd,discount_vnd,total_vnd,payment_method`).
- **Owner Customizer (`CustomizeScreen.tsx`)**: Edit store name/taglines, upload & auto-compress local photos ≤ 800px (`imageCompress.ts`), add/edit/hide menu items & prices, configure idle timeout, or reset back to Demo Template.

---

## 3. Useful Commands

```bash
cd /storage/emulated/0/prj/meo-cafe-pos

npm run typecheck     # Type-check packages/shared, apps/web, apps/server
npm test              # Run all Vitest suites (16 tests passing as of Phase 1B)
npm run build:web     # Production PWA build + dist/precache-manifest.json
npm run preview:web   # Preview built PWA (default port 4173)
npm run dev:web       # Vite HMR dev server (port 5173)
npm run dev:server    # Fastify server on Node 24 (port 3001/health)
```

---

## 4. Carry-Over Roadmap & Next Phase Prompt

### Remaining Phases (in Agreed Order)
1. **Phase 2 (NEXT)** — Cat Roster, Profiles & Tiers, Shift Planner, Welfare Tracking & **Mystery Cat Gacha**
2. **Phase 1C** — VietQR Auto-Confirm, Fastify `POST /webhooks/bank` (SePay adapter + normalized memo matching), SSE push + 5s polling fallback, Manager unmatched/mismatch queue, **Dev Webhook Simulator** + **Guided Client Webhook Setup Wizard**
3. **Phase 3** — Companion Sessions, Package Picker (30/60/90 min + drink bundle + optional cat or Gacha), Timestamp-derived Timer (survives pause/reload/offline), Mid-session Cat Swap (`companion_session_cat`), Overtime billing, Treat caps
4. **Phase 4** — Opt-in Customer Loyalty (points + stamps, favorite cat, export/anonymize), Ingredient Cost & Recipes + Auto Stock Deduction, Low-stock alerts, Owner Dashboard (hourly sales chart, top items, sessions/cat, item margins, cash variance)

---

### Ready-to-Paste Prompt for Phase 2 (Next Session)

```text
Continue `/storage/emulated/0/prj/meo-cafe-pos` from `HANDOFF.md` and `docs/BLUEPRINT.md`.
Execute **Phase 2 — Cat Roster, Tiers, Shifts, Welfare & Mystery Cat Gacha**.

Scope:
1. Add Role-Aware Navigation tabs for **Cats (`Mèo`)** and **Welfare (`Phúc lợi`)**.
2. **Cat Roster & Editable Profile (S5)**:
   - List all cats with custom watercolor avatars (or uploaded ≤800px local photos), tier badge (`kitten | standard | vip` configurable from `settings.cat_tiers`), personality tags, and one-tap instant status pill (`on_floor | resting | off`) with ZERO confirmation dialog (writes `cat_floor_log` + `sync_outbox`).
   - Add / edit cat profile (name, breed, tier, tags, Vietnamese/English bio, favorite treat, daily treat limit, photo upload compressed ≤800px or pick from built-in watercolor portraits).
3. **Welfare Dashboard & Alerts (S7)**:
   - Compute live daily floor minutes and current floor stint from `cat_floor_logs` (timestamps only, works offline).
   - Live rest countdown timer (`rest_until` using `min_rest_min`).
   - Health & vaccine log (`cat_health_records`) with add/edit and upcoming due-date alerts within `health_due_warning_days`.
   - Manager/Owner editable welfare settings (`max_floor_min_per_session`, `min_rest_min`, `max_floor_min_per_day`, `warn_before_min`, `health_due_warning_days`, `max_treats_per_session`, plus customizable cat tier labels & surcharges).
   - Helper `isCatEligibleForAssignment(cat, logs, settings)` blocking any cat that is `resting`, `off`, or at its session/daily floor limit.
4. **Cat Shift Planner**: Simple daily shift schedule (`cat_shifts`) per cat.
5. **Mystery Cat Gacha ("Quay Mèo Ngẫu Nhiên")**:
   - Uses `/art/gacha-capsule-cat.jpg` with a clean watercolor capsule reveal animation.
   - Strictly filters eligible pool via `isCatEligibleForAssignment` (never rolls a resting, off, or over-limit cat).
   - Reveals matched cat's watercolor card, tier, bio, personality tags, and favorite treat (with re-roll option).
6. **Tests & Handoff**:
   - Add Vitest unit tests covering floor-minute derivation, welfare limit alerts, assignment blocking, health due warnings, and welfare-safe Gacha filtering.
   - Run `npm run typecheck`, `npm test`, `npm run build:web`, commit, and update `HANDOFF.md`.
```
