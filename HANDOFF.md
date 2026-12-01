# Mèo Mây Café POS — Session Carry-Over Handoff

> **Project Path**: `/storage/emulated/0/prj/meo-cafe-pos`
> **Last Completed Phase**: **Phase 1C (VietQR Auto-Confirm, Fastify Bank Webhook Server, SSE Push, Dev Simulator & Guided Client Webhook Wizard)**
> **Next Phase**: **Phase 3 (Timed Companion Sessions, Package Picker, Mid-Session Cat Swap, Overtime Billing & Treat Caps)**
> **Reference Blueprint**: `docs/BLUEPRINT.md`

---

## 1. Locked Product & Design Decisions (Do Not Drift)

1. **White-Label Demo + Client Customization**:
   - Generic open-source (MIT) Cat Cafe POS + Cat Companion PWA for Vietnam (`vi` default, `en` toggle; zero hard-coded UI strings).
   - Ships with a pre-seeded **Demo Profile** (**Mèo Mây Café**) customizable by clients (local ≤ 800 px photo uploads, editable descriptions/pricing/branding/tiers, and guided client VietQR/SePay webhook setup in Customize).
2. **Visual System — Kyoto Matcha & Paper Studio**:
   - **Fonts (Locked by User)**:
     - `--font-display`: `'Century Gothic', 'Questrial', 'Mulish', 'Avant Garde', sans-serif`
     - `--font-sans`: `'Verdana', 'Geneva', 'DejaVu Sans', sans-serif`
     - Always use `.tabular-nums` for VND currency and live timers.
   - **Mobile-first zero-zoom rule**: Always use `minmax(0, 1fr)`, `min-width: 0`, `width: 100%` on inputs/selects, and `.form-row-2` / `.form-row-3` responsive grids so narrow 360px phones NEVER overflow horizontally or require zooming out.
   - **Art Assets (`apps/web/public/art/`)**: 8 bespoke copyright-free Japanese watercolor illustrations blended with `.watercolor-art { mix-blend-mode: multiply; }`.
3. **Architecture & Android/Termux Environment Rules**:
   - **No symlinks** on `/storage/emulated/0/`: `.npmrc` sets `bin-links=false`; root `package.json` uses WASM overrides (`esbuild-wasm`, `@rollup/wasm-node`) and runs Vite/Vitest with `--configLoader native`.
   - **Data Integrity**: Client-generated ULIDs, integer VND only, ISO 8601 UTC storage (`Asia/Ho_Chi_Minh` display), order-line snapshots, append-only ledgers (`audit_log`, `bank_event`, `stock_movement`, `loyalty_ledger`), void-with-reason (never hard delete), every mutation wrapped in a single Dexie `rw` transaction that also inserts into `sync_outbox`.
   - **Dexie table note**: Dining tables live in `db.dining_tables` (not `db.tables`).

---

## 2. Completed Phases Inventory

### Phase 1A — Foundation, Data Layer & PWA Shell
- `packages/shared/`: All 26+ Zod entity schemas, ULID + VietQR memo generator/normalizer, VND & `Asia/Ho_Chi_Minh` formatters, derived session timer, WebCrypto `PBKDF2-SHA256` PIN hashing, Vietnam bank BIN directory, SePay & Demo provider adapters, and Demo Cat Cafe seed bundle.
- `apps/web/src/db/`: Dexie schema (`database.ts`), atomic outbox helper, repositories (`orderRepo`, `catRepo`, `catalogRepo`, `authRepo`, `shiftRepo`, `welfareRepo`, `paymentRepo`), idempotent seeder + Demo Reset.

### Phase 1B — Offline Cash POS, Auth, Shifts, CSV & Customizer
- PIN Sign-In (Demo PINs: Staff `1234`, Manager `5678`, Owner `9999`), persisted 5-attempt/60s lockout, configurable idle auto-sign-out.
- Responsive Sell + Tables + Modifiers + Cash Checkout + Manager PIN Gate (void/discount + `audit_log`) + Shifts & Cash Reconciliation + UTF-8 BOM CSV Export + Owner Branding & Menu Customizer.

### Phase 2 — Cat Roster, Tiers, Shifts, Welfare & Mystery Cat Gacha
- Timestamp-derived welfare engine (`welfareRepo.ts`) blocking resting/off/over-limit cats, live floor bars, rest countdown timers, vaccine due alerts, cat shift planner, editable cat profiles/tiers, and welfare-safe **Mystery Cat Gacha** (`CatGachaModal.tsx`).

### Phase 1C — VietQR Auto-Confirm, Bank Webhooks & Guided Setup Wizard
- **Provider Adapter (`packages/shared/src/utils/vietqr.ts`)**: `BankWebhookProviderAdapter`, `sepayAdapter` (`Authorization: Apikey <secret>` per `developer.sepay.vn`), `demoBankAdapter`, and `VIETNAM_BANKS` Napas BIN directory.
- **Fastify Backend (`apps/server/src/app.ts` & `db/adapter.ts`)**:
  - `POST /api/payments/qr`: creates `pending` QR payment + dynamic VietQR URL.
  - `POST /webhooks/bank` (and `/webhooks/bank/:provider`): verifies auth, enforces idempotency via `UNIQUE(provider, provider_txn_id)`, matches normalized bank memos + exact integer VND (`confirmed/auto`), flags wrong amounts as `needs_review/amount_mismatch` (never auto-confirms!), records unknown memos as `unmatched`.
  - `GET /api/payments/:id/events` (SSE real-time push) + `GET /api/payments/:id` (5s polling fallback).
  - `GET /api/bank-events/review`, `POST /api/payments/:id/manual-confirm`, and `POST /api/dev/simulate-webhook`.
- **Frontend (`CashPaymentModal.tsx`, `ShiftsOrdersScreen.tsx`, `CustomizeScreen.tsx`)**:
  - Unified Cash + VietQR Checkout (S3): dynamic VietQR image, `Waiting → Paid` watercolor status + celebration cat, live SSE + 5s polling + offline pending fallback, **Demo Webhook Simulator** (`Exact / Wrong Amount / Unknown Memo`), and Manager PIN Manual Confirm with optional compressed photo attachment.
  - **Manager Bank Review Queue** in Shifts & Orders for `unmatched` / `amount_mismatch` / `needs_review` items.
  - **Guided Client VietQR & Webhook Setup Wizard** in Customize with Vietnam bank dropdown, copyable webhook URL, 4-step bilingual SePay instructions, and live "Test Server Connection" check.

---

## 3. Verification & Run Commands

```bash
cd /storage/emulated/0/prj/meo-cafe-pos

npm run typecheck     # Type-check packages/shared, apps/web, apps/server
npm test              # Run all Vitest suites (26 tests across 7 suites as of Phase 1C)
npm run build:web     # Production PWA build + dist/precache-manifest.json
npm run preview:web   # Preview built PWA (port 4173)
npm run dev:server    # Fastify webhook & SSE server on Node 24 (port 3001)
```

---

## 4. Carry-Over Roadmap & Next Phase Prompt

### Remaining Phases
1. **Phase 3 *(NEXT)*** — Companion Sessions, Package Picker (30/60/90 min + drink bundle + chosen or Gacha cat), Timestamp-derived Timer (survives pause/reload/offline), Mid-session Cat Swap (`companion_session_cat`), Overtime Billing & Treat Caps
2. **Phase 4** — Opt-in Customer Loyalty (points + stamps, favorite cat, export/anonymize), Ingredient Cost & Recipes + Auto Stock Deduction, Low-stock alerts, Owner Dashboard (hourly chart, top items, sessions/cat, item margins, cash variance)

---

### Ready-to-Paste Prompt for Phase 3 (Next Session)

```text
Continue `/storage/emulated/0/prj/meo-cafe-pos` from `HANDOFF.md` and `docs/BLUEPRINT.md`.
Execute **Phase 3 — Companion Sessions, Package Picker, Mid-Session Cat Swap, Overtime Billing & Treat Caps**.

Scope:
1. **Session Repository (`apps/web/src/db/repositories/sessionRepo.ts`)**:
   - `startCompanionSession(db, { storeId, tableId, shiftId, userId, packageItem, drinkItem?, cat?, treatsQty, treatItem?, wasGacha, overtimeRule })`:
     - Validates cat eligibility via `computeCatWelfareSnapshot` BEFORE start (rejects resting/off/over-limit cat; null = "Any available").
     - Enforces configurable `max_treats_per_session` AND cat's `daily_treat_limit`.
     - Atomically creates `order`, `order_line`s (package + optional bundled drink + optional treats + optional cat tier surcharge), `companion_session`, `companion_session_cat`, `audit_log`, and `sync_outbox` in ONE Dexie transaction!
   - `pauseCompanionSession` / `resumeCompanionSession`: persists `paused_at` & accumulates `paused_total_sec` so offline reloads never lose elapsed time.
   - `swapSessionCat`: checks welfare limits BEFORE swap (rejects resting/off/over-limit cat), closes old `companion_session_cat`, opens new `companion_session_cat`, updates `cat_id`, writes `audit_log` + `sync_outbox`.
   - `addSessionTreat`: approved treat items only, enforces session & cat daily cap, appends `order_line` and recalculates order total atomically.
   - `endCompanionSession`: computes elapsed time strictly from timestamps (`computeSessionElapsedSec`), calculates overtime fee from `overtime_rule_json` (`per_block` rounding up per N minutes OR `flat` fee), appends overtime `order_line` if applicable, marks session `ended`, writes `audit_log` + `sync_outbox`.
2. **Screens S8 (Package Picker) & S6 (Active Table Sessions)**:
   - Add a **Sessions (`Phiên mèo`)** tab (or integrate directly with Tables/Sell, keeping mobile nav clean & zero-overflow!).
   - **S8 Package Picker**: 30/60/90 min duration cards, optional bundled drink picker, companion cat picker (shows ONLY welfare-eligible cats + "Any" + 1-tap **Mystery Cat Gacha** button!), approved treat stepper capped by `max_treats_per_session`, Start button.
   - **S6 Active Sessions Screen**: Live ticking timestamp-derived timer (`MM:SS / 60:00`) with watercolor progress bar, **5-minute remaining warning pill**, Pause/Resume, **Swap Cat** (welfare-checked!), Add Treat, End Session (auto-adds overtime charge if over), and **Pay** flowing directly through our Phase 1C Cash + VietQR modal!
   - Manager/Owner editable **Overtime Rule** (`per_block` vs `flat`, `block_min`, `fee_vnd`) inside Welfare/Settings.
3. **Tests & Handoff**:
   - Add Vitest suite `apps/web/src/test/phase3.test.ts` proving: offline reload keeps exact elapsed time (including pause), overtime adds configured charge to the order, swapping to a resting/over-limit cat is rejected, treat cap is enforced, and QR/Cash checkout pays a session order cleanly.
   - Run `npm run typecheck`, `npm test`, `npm run build:web`, commit, and update `HANDOFF.md`!
```
