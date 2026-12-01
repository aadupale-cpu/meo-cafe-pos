# Mèo Mây Café POS — Session Carry-Over Handoff

> **Project Path**: `/storage/emulated/0/prj/meo-cafe-pos`
> **Last Completed Phase**: **Phase 2 (Cat Roster, Profiles & Tiers, Shift Planner, Welfare Tracking & Mystery Cat Gacha)**
> **Next Phase**: **Phase 1C (VietQR Auto-Confirm, Fastify Bank Webhook Server, Dev Webhook Simulator & Guided Client Webhook Setup Wizard)**
> **Reference Blueprint**: `docs/BLUEPRINT.md`

---

## 1. Locked Product & Design Decisions (Do Not Drift)

1. **White-Label Demo + Client Customization**:
   - Generic open-source (MIT) Cat Cafe POS + Cat Companion PWA for Vietnam (`vi` default, `en` toggle; zero hard-coded UI strings).
   - Ships with a pre-seeded **Demo Profile** (**Mèo Mây Café** — 5 categories, 18 items, 6 tables, 6 tiered cats) customizable by clients (local photo uploads auto-compressed ≤ 800 px, editable descriptions/pricing/branding/tiers, and guided client webhook setup in Phase 1C).
2. **Visual System — Kyoto Matcha & Paper Studio**:
   - **Fonts (Locked by User)**:
     - `--font-display`: `'Century Gothic', 'Questrial', 'Mulish', 'Avant Garde', sans-serif`
     - `--font-sans`: `'Verdana', 'Geneva', 'DejaVu Sans', sans-serif`
     - Always use `.tabular-nums` for VND currency and live timers.
   - **Palette**: Warm cold-press watercolor paper (`#FAF7F2`), elevated ivory cards (`#FFFDF9`), espresso ink (`#2B2623`), semantic watercolor washes (`matcha`, `peach`, `lavender`, `espresso`, `rose`).
   - **Art Assets (`apps/web/public/art/`)**: 8 bespoke copyright-free Japanese watercolor illustrations blended with `.watercolor-art { mix-blend-mode: multiply; }`:
     - `mascot-coffee-cat.jpg`, `gacha-capsule-cat.jpg`
     - `cat-mochi.jpg`, `cat-matcha.jpg`, `cat-yuzu.jpg`, `cat-boba.jpg`, `cat-kuro.jpg`, `cat-banhmi.jpg`
   - **Ergonomics**: Tap targets ≥ 48 px, mobile-first portrait + responsive tablet landscape split-screen.
3. **Architecture & Android/Termux Environment Rules**:
   - **No symlinks** on `/storage/emulated/0/`: `.npmrc` sets `bin-links=false`; root `package.json` uses WASM overrides (`esbuild-wasm`, `@rollup/wasm-node`) and runs Vite/Vitest with `--configLoader native`.
   - **Data Integrity**: Client-generated ULIDs, integer VND only, ISO 8601 UTC storage (`Asia/Ho_Chi_Minh` display), snapshots on order lines, append-only ledgers (`audit_log`, `bank_event`, `stock_movement`, `loyalty_ledger`), void-with-reason (never hard delete), every mutation wrapped in a single Dexie `rw` transaction that also inserts into `sync_outbox`.
   - **Dexie table note**: Dining tables live in `db.dining_tables` (not `db.tables`, which is a reserved Dexie property).
   - **Local Backend**: `apps/server` uses Fastify 5 + Node 24's built-in `node:sqlite` (`SqliteServerDb`) for zero-config local dev/tests, with PostgreSQL-compatible DDL in `apps/server/src/db/schema.sql`.

---

## 2. Completed Phases Inventory

### Phase 1A — Foundation, Data Layer & PWA Shell
- `packages/shared/`: All 26+ Zod entity schemas, ULID + VietQR memo generator/normalizer, VND & `Asia/Ho_Chi_Minh` formatters, derived session timer, native WebCrypto `PBKDF2-SHA256` PIN hashing, and Demo Cat Cafe seed bundle.
- `apps/web/src/db/`: Dexie schema (`database.ts`), atomic outbox helper (`outbox.ts`), repositories (`orderRepo.ts`, `catRepo.ts`, `catalogRepo.ts`, `authRepo.ts`, `shiftRepo.ts`, `welfareRepo.ts`), idempotent seeder + Demo Reset (`seed.ts`).
- `apps/web/public/`: `manifest.webmanifest`, offline Service Worker (`sw.js`), auto-generated `dist/precache-manifest.json`.
- `apps/server/`: Fastify `/health` endpoint + `SqliteServerDb` + DDL baseline.

### Phase 1B — Offline Cash POS, Auth, Shifts, CSV & Customizer
- **PIN Sign-In (`PinSignInScreen.tsx`)**: Staff chips (Demo PINs: Staff `1234`, Manager `5678`, Owner `9999`), PBKDF2 offline auth, persisted 5-attempt/60s lockout, configurable idle sign-out.
- **Sell (`SellScreen.tsx`) & Tables (`TablesScreen.tsx`)**: Phone bottom ticket bar + Tablet split-screen, 2-col (3-col wide) menu cards, long-press/button `ModifierModal`, Hold Table, Cash Checkout (`CashPaymentModal`) with quick VND chips + change due, Manager PIN Gate (`ManagerPinModal`) for voids & discounts.
- **Shifts & Orders (`ShiftsOrdersScreen.tsx`)**: Shift clock-in/out with expected vs counted cash reconciliation, petty cash in/out, order history, UTF-8 BOM CSV export (`csvExport.ts`).
- **Customizer (`CustomizeScreen.tsx`)**: Store branding, local photo upload & ≤ 800 px compression (`imageCompress.ts`), menu/pricing editor, Demo Template reset.

### Phase 2 — Cat Roster, Tiers, Shifts, Welfare & Mystery Cat Gacha
- **Welfare Domain Engine (`welfareRepo.ts`)**: Pure timestamp-derived `computeCatWelfareSnapshot` (session stint minutes, daily `Asia/Ho_Chi_Minh` floor minutes, rest timer countdown, vaccine/vet due alerts, strict `isEligibleForAssignment` guard), welfare-safe `rollMysteryCat`, plus atomic repositories for `cat_shifts`, `cat_health_records`, `settings.welfare`, and `settings.cat_tiers`.
- **Cats Roster (`CatsScreen.tsx`) & Profile Editor (`CatProfileModal.tsx`)**: Filterable roster with custom watercolor portraits, customizable tier pills & surcharges, **instant 1-tap `On floor / Resting / Off`** (zero confirmation dialog), editable cat profile (upload ≤ 800 px photo or choose built-in watercolor portraits), today's shift planner, and health/vaccine record log.
- **Mystery Cat Gacha (`CatGachaModal.tsx`)**: Watercolor capsule wobble & reveal using `/art/gacha-capsule-cat.jpg`, optional tier filter, strictly rolls only welfare-eligible cats, 1-tap **"Pick This Cat & Go to Sell"** (displays selected companion pill on the Sell screen ready for Phase 3 sessions).
- **Welfare Dashboard (`WelfareScreen.tsx`)**: Live alert banner, per-cat session & daily floor-time progress bars, rest countdown timer, vaccine due dates, 1-tap status override, today's cat shift overview, and Manager/Owner editable welfare limits & cat tier labels/surcharges.

---

## 3. Verification & Run Commands

```bash
cd /storage/emulated/0/prj/meo-cafe-pos

npm run typecheck     # Type-check packages/shared, apps/web, apps/server
npm test              # Run all Vitest suites (20 tests across 5 suites as of Phase 2)
npm run build:web     # Production PWA build + dist/precache-manifest.json
npm run preview:web   # Preview built PWA (port 4173)
npm run dev:web       # Vite HMR dev server (port 5173)
npm run dev:server    # Fastify server on Node 24 (port 3001)
```

---

## 4. Carry-Over Roadmap & Next Phase Prompt

### Remaining Phases
1. **Phase 1C *(NEXT)*** — VietQR Auto-Confirm, Fastify `POST /webhooks/bank` (SePay adapter + normalized memo matching), SSE push + 5s polling fallback, Manager unmatched/mismatch review queue, **Dev Webhook Simulator** + **Guided Client Webhook Setup Wizard**
2. **Phase 3** — Companion Sessions, Package Picker (30/60/90 min + drink bundle + chosen/Gacha cat), Timestamp-derived Timer (survives pause/reload/offline), Mid-session Cat Swap (`companion_session_cat`), Overtime billing, Treat caps
3. **Phase 4** — Opt-in Customer Loyalty (points + stamps, favorite cat, export/anonymize), Ingredient Cost & Recipes + Auto Stock Deduction, Low-stock alerts, Owner Dashboard (hourly chart, top items, sessions/cat, item margins, cash variance)

---

### Ready-to-Paste Prompt for Phase 1C (Next Session)

```text
Continue `/storage/emulated/0/prj/meo-cafe-pos` from `HANDOFF.md` and `docs/BLUEPRINT.md`.
Execute **Phase 1C — VietQR Auto-Confirm, Bank Webhook Server, Dev Simulator & Guided Client Webhook Wizard**.

Scope:
1. **Provider Adapter Interface (`packages/shared` + `apps/server`)**:
   - Define `BankWebhookProviderAdapter` (`name`, `verify(headers, rawBody, secret)`, `parse(payload)`, `buildQrUrl({ bankBin, accountNo, accountName, amountVnd, memoCode })`).
   - Implement **SePay adapter** (per developer.sepay.vn: `Authorization: Apikey <key>`, idempotent `id` -> `provider_txn_id`, `transferType === 'in'`, `transferAmount`, `content`, VietQR `https://img.vietqr.io/image/<bin>-<acc>-compact2.png?amount=...&addInfo=...&accountName=...`) plus a **Demo Simulator adapter** for offline/demo profile testing.
2. **Fastify Backend (`apps/server`)**:
   - `POST /api/payments/qr`: creates a server-tracked `pending` payment with unique `memo_code` (`generateMemoCode('ORD')`), returns VietQR URL + status.
   - `POST /webhooks/bank`: verifies provider auth, inserts `bank_event` (`UNIQUE(provider, provider_txn_id)` — replaying the same webhook 3x confirms only once and returns 2xx quickly), matches pending payment using normalized substring matching (`matchesBankMemo`) + exact integer `amount_vnd`.
     - Exact match -> `payment.status = 'confirmed'`, `confirm_source = 'auto'`, `bank_event.match_status = 'matched'`.
     - Memo match + wrong amount -> `payment.status = 'needs_review'`, `bank_event.match_status = 'amount_mismatch'` (NEVER auto-confirmed!).
     - Unknown memo -> `bank_event.match_status = 'unmatched'`.
   - `GET /api/payments/:id/events` (SSE real-time push) + `GET /api/payments/:id` (5s polling fallback).
   - `GET /api/bank-events/review` + `POST /api/payments/:id/manual-confirm` (manager review queue).
   - `POST /api/dev/simulate-webhook` (enabled in demo/dev mode to trigger exact match, wrong amount, or unmatched transfer live).
3. **Frontend S3 QR Payment Flow (`apps/web`)**:
   - Upgrade `CashPaymentModal` / Checkout into a unified **Pay Modal (Cash + VietQR)** showing the dynamic VietQR image, amount, `memo_code`, live `Waiting -> Paid` watercolor pill (SSE + 5s polling + offline pending banner), Cash fallback, Manual Confirm (Manager PIN + reason + optional compressed photo attachment), and a **Simulate Bank Transfer** button when `store.is_demo === true`!
   - Add a **Manager Bank Review Queue** inside Shifts & Orders for `unmatched` / `amount_mismatch` events.
   - Add a **Guided Client Webhook Setup Wizard** inside Customize (Owner): enter Bank BIN (dropdown of major Vietnamese banks: MB, Vietcombank, Techcombank, ACB, BIDV, TPBank, VPBank...), Account No, Account Name, Provider (`Demo | SePay | Custom`), step-by-step setup instructions (`vi` & `en`) with copyable webhook URL, and a "Test Webhook" verification button.
4. **Tests & Handoff**:
   - Add Vitest integration tests proving: replaying 1 webhook 3x confirms once, wrong amount sets `needs_review` and never confirms, unknown memo creates `unmatched`, normalized bank memo (`FT... ORD7K4M9P`) matches cleanly.
   - Run `npm run typecheck`, `npm test`, `npm run build:web`, commit, and update `HANDOFF.md`!
```
