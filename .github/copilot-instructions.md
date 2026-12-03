# Studio Gear – Copilot instructions

Hebrew, RTL school-management system (equipment loans, class schedule, students, teachers, exams, calendar, messages). **Primarily for secretaries/staff**; students only use the kiosk (`pages/kiosk`) – there is no student or parent personal portal. UI text and data are Hebrew; keep files UTF-8.

## Layout
- `backend/` – Node (CommonJS) + Express 5 + `better-sqlite3`. A single large `index.js` (~5000 lines) wires everything; feature logic lives in sibling modules.
- `frontend/` – Angular 21 standalone components, lazy-loaded via `loadComponent` in `src/app/app.routes.ts`; all routes sit under `authGuard`. HTTP goes through `services/api.service.ts`; shared types in `models.ts`.
- Root `package.json` only has convenience scripts. The `Dockerfile` builds the frontend and serves `frontend/dist/frontend/browser` from the Express server (single process, port 3000).

## Commands
```bash
# install (each package separately)
cd backend && npm install
cd frontend && npm install

# run (two terminals) – frontend proxies /api and /uploads to :3000 (proxy.conf.json)
cd backend && node index.js
cd frontend && ng serve          # or `npm run dev` from repo root (Windows, opens both)

# first admin account (no default user exists)
cd backend && npm run create-admin     # also: reset-password, make-cert

# tests (Node built-in runner, no framework)
cd backend && npm test                                   # all
cd backend && node --test test/room-bookings.test.js     # single file
cd backend && node --test --test-name-pattern="name" test/x.test.js
cd frontend/test && node --test hebrew-date.test.mjs     # imports .ts directly (needs Node with TS stripping)
cd frontend && npm run build
```
No linter is configured (only a Prettier config in `frontend/`). `start-server.bat` builds the frontend then runs the backend for shared LAN use.

## Backend architecture
- **Feature-module pattern**: each file (`room-bookings.js`, `track-schedule.js`, `student-weddings.js`, `message-replies.js`, …) exports `initializeX(db)` (idempotent `CREATE TABLE IF NOT EXISTS`) and often `registerXRoutes(app, db, …)`; `index.js` calls them. Pure helpers (`schedule-conflicts.js`, `schedule-series.js`, `schedule-change.js`, `student-import.js`, `database-report.js`) are kept DB/Express-free where possible so they're unit-testable.
- **Schema migrations are inline**: new tables use `CREATE TABLE IF NOT EXISTS`; new columns use a `PRAGMA table_info` check then `ALTER TABLE ... ADD COLUMN` (see `index.js` ~L455-470). No migration tool.
- **Auth/permissions**: all `/api` requests pass `authenticate, authorizeApi, authorizePermission` (`index.js` ~L293). `permissions.js` holds `PERMISSION_CATALOG` (keys × actions view/create/edit/delete) and `apiRoutes`, a regex table mapping API paths to permission keys via `getApiPermission`. **A new API route must be added to that table** (and the catalog if it's a new area). Entries with `supportsChange: false` are view-only.
- Sessions are cookie-based (`studio_session`, `auth-utils.js`); HTTPS turns on automatically if `certs/key.pem` + `cert.pem` exist (`STUDIO_CERT_DIR` overrides).
- `STUDIO_DATA_DIR` relocates the SQLite DB, `uploads/`, and `requirement-files/` (Docker uses `/data`). `*.db`, `uploads/`, `requirement-files/`, `certs/` are gitignored – never commit them. `tmp_*.js` in `backend/` are one-off inspection scripts.
- **Tests** build `new Database(':memory:')`, create only the minimal tables needed, then call the module's `initializeX(db)` – follow this rather than booting `index.js`.
- **Scheduling domain**: weekly `schedule_slots` (`series_id` for recurring lessons); classes identified by `class_year` + `class_parallel`; conflicts are checked for both class and teacher; calendar events/holidays can block lessons; room assignment is separate (`room-map`, `room-bookings`). Reuse the existing conflict/series/copy helpers.

## Frontend conventions
- Pages in `src/app/pages/<name>/`, reusable pieces in `components/`, pure helpers in `utils/` (framework-free so Node tests can import them).
- New page = new lazy `loadComponent` route in `app.routes.ts`; keep frontend permission checks aligned with the backend catalog keys.
- Styling: turquoise theme (`#0d9488`) as CSS variables in `frontend/src/styles.scss` – change colors there, not per component. Emojis only for functional UI (search, delete, message reactions), not headings.
- Hebrew dates use `@hebcal/core` (`hebrew-date.ts`); scanning uses `@zxing`, barcode generation uses `bwip-js` on the backend.
