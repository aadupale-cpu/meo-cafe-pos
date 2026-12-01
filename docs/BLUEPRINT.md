# Mèo Mây Café POS — Upgraded Master Blueprint

Generic, white-label, offline-first **Cat Cafe POS + Cat Companion PWA** designed for small cafes in Vietnam (bilingual Vietnamese default & English). Built to run out-of-the-box in **Demo Mode** with realistic cat cafe templates, while allowing any cafe owner to customize branding, photos, menu items, pricing, cat profiles/tiers, and bank webhook credentials directly in the app.

---

## Visual Direction: Kyoto Matcha & Paper Studio

- **Canvas**: Warm cold-press watercolor paper (`#FAF7F2`) & elevated parchment (`#FFFDF9`), paired with deep espresso ink (`#2B2623`) for WCAG AAA legibility under bright cafe lighting.
- **Functional Watercolor Washes**:
  - **Matcha Sage** (`#DDE9DC` / `#3E6B4B`): Paid, On Floor, Available, Primary positive actions.
  - **Terracotta Peach** (`#F9E3D6` / `#B85D3E`): Waiting for payment, Warning, Rest Due Soon.
  - **Dusty Lavender** (`#EAE5F4` / `#5F5080`): Resting, Paused, Companion Sessions, Gacha.
  - **Caramel Espresso** (`#EFE5D8` / `#7A4E32`): Coffee / Active selections.
  - **Rose Clay** (`#F8DCE0` / `#A63D4B`): Void, Urgent Alert, Off Floor.
- **Typography**: `Century Gothic` variations (`Century Gothic`, `Questrial`, `Mulish`) for headings, cat names & brand display + `Verdana` (`Verdana`, `Geneva`) for ultra-legible POS controls & body copy, with `tabular-nums` for VND currency and timers.
- **Art**: Bespoke Kyoto watercolor cat illustrations (`/art/*.jpg`) blended seamlessly onto paper with `mix-blend-mode: multiply`, plus local photo upload & auto-compression (max 800 px long edge) for real cafe customization.
- **Ergonomics**: Minimum `48px` tap targets, mobile-first portrait flow for roving floor staff, responsive split-screen landscape layout for counter tablets.

---

## Core Upgrades Over the Original PDF Brief

1. **Sync & Audit Integrity**: Added `updated_at` & `created_at` to all mutable entities (required for last-write-wins sync), atomic local Dexie transactions writing data + `sync_outbox` together.
2. **Complete Session & Welfare Tracking**:
   - `companion_session` includes `status` (`active | paused | ended`) and `paused_at` so offline reloads preserve paused time.
   - `companion_session_cat` records every cat assigned during a session (so mid-session cat swaps keep accurate floor minutes & reporting per cat).
   - Cat **Tiers** (`kitten | standard | vip` — customizable labels & optional surcharge) + **Mystery Cat Gacha** strictly filtered by live welfare eligibility (`on_floor`, under floor limit, not resting).
   - Optional **daily treat cap per cat** in addition to per-session treat limit.
3. **Real-World Vietnam POS**:
   - Nullable `order.table_id` for quick takeaway/counter orders.
   - `tendered_vnd`, `change_vnd`, `shift_id`, and `cash_movement` (petty cash in/out) for accurate cash drawer reconciliation.
   - Collision-safe VietQR short memo codes (`ORD7K4M9P`, avoiding `0/O/1/I`) + normalized substring matching (handles Vietnamese banks stripping hyphens or wrapping memos).
   - Native WebCrypto `PBKDF2-SHA256` PIN hashing (zero WASM deps, offline-safe on mobile) + persisted failed-attempt lockout in IndexedDB.
4. **White-Label Demo + Guided Setup**:
   - Ships with a rich **Demo Profile** (Coffee, Tea & Specialty, Pastries & Desserts, Cafe Food, Cat Treats & Sessions, 6 tiered cats with custom watercolor portraits).
   - Guided **Store & Webhook Setup Wizard** (in Owner settings) so clients can configure their logo, store name, bank BIN/account, and SePay/provider webhook with step-by-step instructions (`vi`/`en`) and a live test ping.
   - Zero-config local backend (`apps/server`) using Node 24's built-in `node:sqlite` for local dev & tests, with a clean repository adapter for PostgreSQL in production.

---

## Execution Phases

| Phase | Scope | Key Deliverables |
| :--- | :--- | :--- |
| **1A** | Foundation, Upgraded Data Layer, Design System, Offline Shell | Monorepo (`packages/shared`, `apps/web`, `apps/server`), Zod schemas, Dexie DB + atomic outbox repositories, demo seed templates, Kyoto Matcha design system + watercolor art, PWA offline shell, Fastify `/health` + SQLite adapter, unit tests. |
| **1B** | Offline Cash POS & Store Customization | PIN sign-in (PBKDF2 + persisted lockout), responsive Phone + Tablet Sell screen, modifiers, takeaway + tables, cash tendered/change, shifts + cash reconciliation, void/discount (manager PIN + audit log), UTF-8 BOM CSV export, Menu/Photo/Template editor. |
| **2** | Cat Roster, Tiers, Welfare & Mystery Cat Gacha | Cat roster & editable profiles (photo upload, tiers, tags), one-tap `on_floor / resting / off` + rest timers, Shift Planner, Welfare alerts (floor limits, rest due, vaccine due, daily treat cap), **Welfare-Safe Mystery Cat Gacha** with capsule animation. |
| **1C** | VietQR Auto-Confirm & Guided Webhook Setup | VietQR generator, Fastify `POST /webhooks/bank` (SePay adapter, idempotent `bank_event`, normalized memo + exact amount match), SSE push + 5s polling fallback, Manager unmatched/mismatch review queue, **Dev Webhook Simulator** + **Guided Client Webhook Wizard**. |
| **3** | Companion Sessions, Packages & Treats | Package picker (30/60/90 min + drink bundle + optional cat or Gacha roll), timestamp-derived timer surviving reload/pause/offline, mid-session cat swap with `companion_session_cat` log, configurable overtime billing, treat caps. |
| **4** | Loyalty, Recipes/Stock & Owner Dashboard | Opt-in customer lookup (points + stamps, favorite cat, anonymize/export), ingredient `cost_per_unit_vnd` + recipes + automatic sale stock deduction, low-stock list, Owner Dashboard (sales by hour, top items, sessions/cat, item margins, cash variance). |
