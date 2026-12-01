# Mèo Mây Café POS — Project Rules

- **Aesthetic & Typography**: Maintain the **Kyoto Matcha & Paper Studio** watercolor palette (`#FAF7F2` warm paper, `#2B2623` ink, functional matcha/peach/lavender/espresso/rose washes, `.watercolor-art { mix-blend-mode: multiply }`). Keep `--font-display` on Century Gothic variations (`'Century Gothic', 'Questrial', 'Mulish', sans-serif`) and `--font-sans` on `'Verdana', 'Geneva', sans-serif`, with `.tabular-nums` on VND amounts and timers.
- **White-Label Demo First**: Ship rich customizable cat-cafe templates (food, drinks, pastries, tiered cats, welfare-safe Gacha) alongside client customization tools (local photo uploads compressed <= 800 px, editable descriptions/pricing, and guided bank webhook setup).
- **Data Integrity**: Integer VND only; ISO 8601 UTC storage (`Asia/Ho_Chi_Minh` display); client-generated ULIDs; snapshots on order lines; append-only ledgers; void-with-reason (never hard delete); wrap every Dexie write + `sync_outbox` insert in a single `rw` transaction.
- **Dexie Naming Guardrail**: Keep the dining tables store named `dining_tables` (never `tables`, which shadows `Dexie.prototype.tables`).
- **Session Carry-Over**: Update `HANDOFF.md` after every completed phase and verify `npm run typecheck`, `npm test`, and `npm run build:web` before committing.
