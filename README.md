# Mèo Mây Café POS — Cat Cafe POS + Cat Companion PWA

Offline-first, open-source (MIT) Point-of-Sale & Cat Companion Progressive Web App designed for cat cafes in Vietnam, crafted in the **Kyoto Matcha & Paper Studio** watercolor aesthetic.

## Architecture & Repo Tree

```text
meo-cafe-pos/
├── docs/
│   └── BLUEPRINT.md              # Upgraded master plan & phase roadmap
├── packages/shared/              # Shared TypeScript types, Zod schemas, ULID/memo, PBKDF2 PIN, Demo templates
├── apps/web/                     # React 19 + Vite PWA, Dexie IndexedDB, i18n (vi/en), Kyoto Matcha watercolor UI
│   └── public/art/               # Custom Japanese watercolor cat & mascot illustrations
└── apps/server/                  # Fastify API (Node 24 built-in SQLite for local dev, PostgreSQL schema for prod)
```

## Run Steps

```bash
# 1. Install dependencies (uses .npmrc bin-links=false for cross-platform/Termux safety)
npm install

# 2. Run typecheck across shared, web, and server
npm run typecheck

# 3. Run all unit tests (shared schemas/crypto, Dexie offline repos, Fastify server)
npm test

# 4. Start the offline-first PWA frontend (http://localhost:5173)
npm run dev:web

# 5. Start the Fastify backend server (http://localhost:3001/health)
npm run dev:server

# 6. Build the production PWA bundle + precache manifest
npm run build:web
```

## Demo Profile Credentials (Phase 1B+)

- **Owner (`Chủ quán`)**: PIN `9999`
- **Manager (`Quản lý Linh`)**: PIN `5678`
- **Staff (`Nhân viên Minh`)**: PIN `1234`
