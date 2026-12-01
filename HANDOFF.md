# Mèo Mây Café POS — Session Carry-Over Handoff

> **Project Path**: `/storage/emulated/0/prj/meo-cafe-pos`
> **Last Completed Phase**: **Phase 3 (Timed Companion Sessions, Package Picker S8, Active Sessions S6, Mid-Session Cat Swap, Overtime Billing & Treat Caps)**
> **Next Phase**: **Phase 4 (Opt-In Customer Loyalty, Ingredient Recipes & Stock Deduction, Owner Analytics Dashboard)**
> **Reference Blueprint**: `docs/BLUEPRINT.md`

---

## 1. Locked Product & Design Decisions (Do Not Drift)

1. **White-Label Demo + Client Customization**:
   - Generic open-source (MIT) Cat Cafe POS + Cat Companion PWA for Vietnam (`vi` default, `en` toggle; zero hard-coded UI strings).
   - Ships with a pre-seeded **Demo Profile** (**Mèo Mây Café**) customizable by clients (local ≤ 800 px photo uploads, editable descriptions/pricing/branding/tiers, welfare & overtime limits, and guided client VietQR/SePay webhook setup).
2. **Visual System — Kyoto Matcha & Paper Studio**:
   - **Fonts (Locked by User)**:
     - `--font-display`: `'Century Gothic', 'Questrial', 'Mulish', 'Avant Garde', sans-serif`
     - `--font-sans`: `'Verdana', 'Geneva', 'DejaVu Sans', sans-serif`
     - Always use `.tabular-nums` for VND currency and live timers.
   - **Mobile-first zero-zoom rule**: See `/storage/emulated/0/prj/AGENTS.md` and `/storage/emulated/0/prj/meo-cafe-pos/AGENTS.md` (always use `minmax(0, 1fr)`, `min-width: 0`, `width: 100%` on inputs/selects, `.form-row-2` / `.form-row-3`).
   - **Art Assets (`apps/web/public/art/`)**: 8 bespoke copyright-free Japanese watercolor illustrations blended via `.watercolor-art { mix-blend-mode: multiply; }`.
3. **Android / Termux Build Rules**: See global skill `termux-node-web-dev` (`bin-links=false`, WASM `esbuild`/`rollup` overrides, `--configLoader native`, Node 24 `node:sqlite` + direct `.ts` imports in `apps/server`).

---

## 2. Completed Phases Inventory

### Phase 1A — Foundation, Data Layer & PWA Shell
- `packages/shared/`: All 26+ Zod schemas, ULID + VietQR memo normalizer, VND/`Asia/Ho_Chi_Minh` formatters, derived session timer, PBKDF2-SHA256 PIN hashing, SePay & Demo webhook adapters, Vietnam Napas BIN list, Demo Cat Cafe seed bundle.
- `apps/web/src/db/`: Dexie schema (`database.ts`, dining tables store named `dining_tables`), atomic `sync_outbox` repositories (`orderRepo`, `catRepo`, `catalogRepo`, `authRepo`, `shiftRepo`, `welfareRepo`, `paymentRepo`, `sessionRepo`), idempotent seeder + Demo Reset.

### Phase 1B — Offline Cash POS, Auth, Shifts, CSV & Customizer
- PIN Sign-In (Demo PINs: Staff `1234`, Manager `5678`, Owner `9999`), persisted 5-attempt/60s lockout, configurable idle sign-out.
- Responsive Sell + Tables + Modifiers + Cash Checkout + Manager PIN Gate + Shifts & Cash Reconciliation + UTF-8 BOM CSV Export + Owner Branding & Menu Customizer.

### Phase 2 — Cat Roster, Tiers, Shifts, Welfare & Mystery Cat Gacha
- Timestamp-derived welfare engine (`welfareRepo.ts`) blocking resting/off/over-limit cats, live floor bars, rest countdown timers, vaccine due alerts, cat shift planner, editable cat profiles/tiers, and welfare-safe **Mystery Cat Gacha** (`CatGachaModal.tsx`).

### Phase 1C — VietQR Auto-Confirm, Bank Webhooks & Guided Setup Wizard
- Fastify webhook & SSE server (`apps/server/src/app.ts` on port `3001`), idempotent `POST /webhooks/bank`, SSE push + 5s polling, Manager Bank Review Queue, Demo Webhook Simulator, and Guided Client VietQR & SePay Setup Wizard in Customize.

### Phase 3 — Timed Companion Sessions, Packages, Cat Swap, Overtime & Treats
- **Session Repository (`sessionRepo.ts`)**:
  - `startCompanionSession`: validates cat welfare eligibility + treat caps before start; atomically writes `order`, `order_line`s (package + optional 0 VND bundled drink + optional tier surcharge + optional approved treats), `companion_session`, `companion_session_cat`, `audit_log`, and `sync_outbox`.
  - `pauseCompanionSession` / `resumeCompanionSession`: persists `paused_at` & accumulates `paused_total_sec` so offline reload keeps exact elapsed time.
  - `swapSessionCat`: checks welfare limits before swap (rejects resting/off/over-limit cats), records full cat assignment history in `companion_session_cats`.
  - `addTreatToSession`: approved treats only, enforces `max_treats_per_session` AND cat's `daily_treat_limit`.
  - `endCompanionSession`: calculates elapsed time strictly from timestamps, applies configurable `overtime_rule` (`per_block` round-up OR `flat`), appends overtime `order_line` to order, closes session atomically.
- **UI (`PackagePickerModal.tsx`, `SessionsPanel.tsx`, integrated into `TablesScreen.tsx`, `WelfareScreen.tsx`, `App.tsx`)**:
  - S8 Package Picker (30/60/90 min cards, optional bundled drink, welfare-eligible cats + Any + 1-tap Gacha, capped treat stepper).
  - S6 Active Sessions with live 1s timestamp-derived clock, watercolor progress bar, 5-minute warning pill, live overtime badge, Pause/Resume, Swap Cat, +Treat, End, and unified Cash + VietQR Checkout.
  - Manager/Owner editable Overtime Rule inside Welfare settings.

---

## 3. Verification & Run Commands

```bash
cd /storage/emulated/0/prj/meo-cafe-pos

npm run typecheck     # Type-check packages/shared, apps/web, apps/server
npm test              # Run all Vitest suites (29 tests across 8 suites as of Phase 3)
npm run build:web     # Production PWA build + dist/precache-manifest.json
npm run preview:web   # Preview built PWA (port 4173)
npm run dev:server    # Fastify webhook & SSE server on Node 24 (port 3001)
```

---

## 4. Next & Final Phase Prompt — Phase 4

```text
Continue `/storage/emulated/0/prj/meo-cafe-pos` from `HANDOFF.md`, `AGENTS.md`, and `docs/BLUEPRINT.md`.
Execute **Phase 4 — Opt-In Customer Loyalty, Ingredient Recipes & Stock Deduction, and Owner Dashboard (S4)**.

Scope:
1. **Loyalty Repository (`apps/web/src/db/repositories/loyaltyRepo.ts`)**:
   - Opt-in customer lookup & registration by phone number (optional on every sale; records `consent_at`).
   - Append-only `loyalty_ledger` storing `points_delta` (derived from VND spent via `settings.loyalty.vnd_per_point`) and `stamps_delta` (derived per companion session via `settings.loyalty.stamps_per_session`). Balance is always derived by summing ledger rows.
   - `favorite_cat` per customer (shown automatically when customer is selected at session start or Sell!).
   - **Customer Data Export (JSON) & Delete/Anonymize on Request**: anonymizes `customer` (`display_name = 'Anonymous'`, `contact = null`, `anonymized_at = now`) while preserving `loyalty_ledger` rows and financial totals!
2. **Stock & Recipes Repository (`apps/web/src/db/repositories/stockRepo.ts`)**:
   - Manage `ingredient` (`g | ml | pcs`, `cost_per_unit_vnd`, `reorder_level`) and `recipe_line`s linking menu items to ingredients.
   - `deductStockForPaidOrder`: whenever an order is paid (cash or QR), automatically writes append-only `stock_movement` rows (`reason = 'sale'`, negative `qty_delta`) + `sync_outbox` atomically!
   - `recordStockMovement` (`purchase | waste | count_adjust`) and derived current stock balance per ingredient (`sum(qty_delta)`), flagging any ingredient at or below `reorder_level` in the **Low-Stock List** (works offline & online!).
   - Seed starter opening stock (`purchase` movements) in `seed.ts` so the demo shows realistic balances and low-stock behavior immediately.
3. **Owner Analytics & Reporting Engine (`apps/web/src/db/repositories/reportRepo.ts`)**:
   - Rebuilt strictly from ledgers and orders (`paid` orders, excluding `void`):
     - Today / range KPIs: Total Sales (VND), Order Count, Average Ticket (VND), Shift Cash Variance (`counted / expected`, `Δ`).
     - **Sales by Hour** (Asia/Ho_Chi_Minh 0–23h bar chart).
     - **Top Selling Items** (by quantity & revenue).
     - **Sessions per Cat** (computed accurately from `companion_session_cats` + `companion_sessions`).
     - **Ingredient Cost & Margin per Item** (`price_vnd - sum(recipe.qty * ingredient.cost_per_unit_vnd)` and margin %).
     - **Low-Stock Ingredients List**.
4. **UI (S4 Owner Dashboard + Customer Loyalty + Recipes/Stock — Zero-Zoom 360px Mobile-First)**:
   - Integrate **Owner Dashboard (S4)** cleanly for `owner` & `manager` (accessible via a clean top segmented switcher in Shifts/Reports or Customize so mobile bottom nav stays spacious at ≤6 tabs!).
   - Add opt-in **Customer Lookup Pill** on Sell & Package Picker (shows points, stamps, and favorite cat badge; 1-tap opt-in registration; export/anonymize in Customer panel).
   - Add **Recipes & Stock Manager** panel (view stock levels, restock/waste adjustment, edit ingredient cost & recipe lines).
5. **Tests & Final Handoff**:
   - Add Vitest suite `apps/web/src/test/phase4.test.ts` proving:
     - Deleting/anonymizing a customer anonymizes personal data while keeping ledger rows and totals intact.
     - Margin calculation matches hand calculation for 3 sample menu items (`Cà phê sữa đá`, `Kyoto Matcha Latte`, `Ciao Churu`).
     - Completing a sale writes `stock_movement (reason=sale)` and updates the low-stock list immediately offline.
     - Loyalty points & stamps derive accurately from append-only ledger rows.
   - Run `npm run typecheck`, `npm test`, `npm run build:web`, commit, and update `HANDOFF.md`!
```
