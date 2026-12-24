# Paisa — your money, clearly

Paisa is a local-first expense manager built for Indian bank statements. Upload a CSV, Excel or PDF statement, get clean categorised transactions (Zepto → Groceries, Zomato → Food & Dining, CRED card payments → excluded transfers), see where the month went, and split shared bills without the awkward maths.

It runs in two modes with the same UI:
- **Browser-local (default for static builds, including GitHub Pages):** all accounts, imports, categorisation, dashboard maths and splits run in the browser with no API server. Data lives in `localStorage`, statements are parsed locally with SheetJS and PDF.js, and scanned PDF statements are OCR'd in-browser with Tesseract.js — no API token or upload.
- **Full-stack:** the same React app talks to the included FastAPI + SQLAlchemy + SQLite backend (used by `./start.sh`, `npm run dev`, or a hosted API).

**Stack:** FastAPI + SQLAlchemy + SQLite on the backend (optional), React + TypeScript + Vite + Tailwind CSS + Recharts on the frontend, plus `xlsx`, `pdfjs-dist` and `tesseract.js` for in-browser imports and OCR.

---

## Run it locally

```bash
./start.sh
```

Then open **http://localhost:8000**.

| | |
|---|---|
| Demo login | `demo@paisa.app` / `demo1234` |
| API docs | http://localhost:8000/docs |
| Stop | `./stop.sh` |
| Wipe all local data & reseed demo | `./reset-demo.sh` |

The start script installs dependencies if needed, builds the React app against the local FastAPI backend, starts FastAPI, and serves both the API and frontend from one port. In this workspace it uses the bundled toolchain under `.tools/node` and `uv` from `~/.local/bin`; on another machine you need **Python 3.12+**, **uv**, and **Node.js 22+**.

### Browser-local mode (no backend)

```bash
cd frontend
npm install
npm run build
npm run preview
```

Open the preview URL — the app seeds the demo workspace in the browser and stores everything in `localStorage`. No Python server or database is needed. Use **Import statement** to try CSV, XLSX, PDF or scanned-PDF uploads; parsing, OCR, categorisation, duplicate checks and split balances all happen client-side. `npm run build` automatically copies the OCR worker, WebAssembly core and English language data into `dist/ocr`.

### Development mode

```bash
# terminal 1 — API with auto-reload
cd backend && uv run uvicorn app.main:app --reload --port 8000

# terminal 2 — Vite dev server with /api proxy
cd frontend && npm run dev
```

Frontend: http://localhost:5173 · API: http://localhost:8000 (`.env.development` sets `VITE_LOCAL_API=false` so dev mode uses the FastAPI backend).

### Tests

```bash
cd backend && uv run pytest -q     # API + parser tests
cd frontend && npm run build       # TypeScript check + production build
```

---

## What's inside

### 1. Statement import
- **CSV, XLSX and PDF** uploads up to 10 MB, with drag-and-drop.
- Handles bank CSV quirks: preamble rows, comma/semicolon/tab separators, `Withdrawal`/`Deposit` columns, signed `Amount` columns, `DR`/`CR` or `Debit`/`Credit` type columns, and Indian date formats (`01/12/2026` = 1 December).
- **PDFs:** password-protected PDFs are supported (password is used only to open the file and never stored). In backend mode, table extraction is tried first, then a best-effort text-line parser. In browser-local mode, PDF.js extracts the text layer and parses it with the same heuristics; if a PDF has no text layer (a scanned/image-only statement), pages are rendered locally and OCR'd with Tesseract.js using the bundled English model. No API token, cloud OCR service or network upload is used. OCR runs per page and can take a few seconds; check the review screen carefully, especially for rotated or low-quality scans.
- **Review before saving:** every parsed row is shown with date, merchant, narration, suggested category and amount. Change categories, uncheck rows, cancel, or confirm.
- **Duplicate protection:** re-uploading the same statement flags already-imported rows and skips them. Identical legit rows inside a single statement still import separately.
- **Import history:** completed, awaiting-review and cancelled imports, with resume for anything left under review.
- **Sample statement:** download one from the Import page to try the flow immediately.

A typical CSV:

```csv
Txn Date,Narration,Withdrawal Amt.,Deposit Amt.,Closing Balance
01/12/2026,NEFT CR ACME TECHNOLOGIES SALARY,,"1,25,000.00","1,25,000.00"
02/12/2026,UPI/DR/408812345672/ZEPTO MARKETPLACE/YESB/PAYMENT,"1,248.00",,"1,23,752.00"
```

### 2. Rules-based categorisation
- Built-in Indian merchant rules: Zepto, Blinkit, BigBasket, DMart, Zomato, Swiggy, Domino's, Uber, Ola, Rapido, IRCTC, MakeMyTrip, Amazon, Flipkart, Myntra, Netflix, Spotify, Jio, Airtel, BESCOM, Zerodha, Groww, Pharmeasy, Apollo, and more.
- Transfers (credit card payments, self transfers) are automatically excluded from spending.
- Credits matching a merchant (for example `ZOMATO REFUND`) are treated as refunds that reduce that category's spending, not as income or new expenses.
- Unknown debits start as **Uncategorized** and appear in a dashboard alert. Editing a merchant/category can tick **Remember this for similar transactions**, creating a personal rule that applies to future imports.
- Rules are explainable and offline — no statement content is sent to an AI service.

### 3. Monthly dashboard
- Total spent (after split shares and refunds), money in, net cash flow, and money owed to you.
- Category donut with amounts and percentages; top merchants with bars; daily spending chart with peak-day highlight; recent activity.
- Month picker and comparison with the previous month.
- Alert for uncategorised transactions, linking straight to the filtered list.
- Spend excludes income, transfers, excluded transactions and settlements. Split bills count **only your share**. Refunds reduce spending in their category.

### 4. Transactions
- Search by merchant, narration or category; filter by month, type, category and “needs category”.
- Grouped by date with a per-day spending total.
- Transaction detail modal: recategorise, rename merchant, exclude from spending, remember a rule, delete, or start a split.
- Manual entries for cash purchases, with the same auto-categorisation logic.
- Everything is editable after import; imported descriptions stay visible for auditability.

### 5. Split bills
- Split any expense **equally** or by **exact amounts**; your share is calculated automatically and absorbs any paise rounding remainder.
- Track per-person balances, record partial or full payments, and remove payments/splits.
- Ending a split restores the full expense to your spending; deleting a transaction also removes its split.
- Split creation is available from a transaction's detail modal or from **Split bills → New split**.
- No real money moves — Paisa only tracks who owes whom.

---

## Project layout

```text
.
├── start.sh / stop.sh / reset-demo.sh
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI app, API mounting, SPA serving
│   │   ├── models.py            # SQLAlchemy models
│   │   ├── schemas.py           # Pydantic request/response models
│   │   ├── routers/             # auth, accounts, categories, transactions, imports, splits, dashboard
│   │   ├── services/
│   │   │   ├── parser.py        # CSV / XLSX / PDF statement parsing
│   │   │   ├── categorizer.py   # merchant rules + personal rules
│   │   │   ├── ledger.py        # split balances
│   │   │   ├── demo.py          # deterministic demo workspace
│   │   │   └── serializers.py
│   │   └── core/                # settings, password hashing, JWT
│   ├── tests/                   # pytest suite + PDF fixtures
│   ├── pyproject.toml
│   └── .env.example
└── frontend/
    ├── src/
    │   ├── pages/               # Login, Dashboard, Transactions, Import, Splits
    │   ├── components/          # Layout, modals, split dialog, charts helpers
    │   ├── context/             # auth + toasts
    │   └── lib/
    │       ├── api.ts           # picks browser-local or HTTP backend
    │       └── local/           # localStorage DB, parser + OCR, categorizer, demo seed
    ├── scripts/                 # copies self-hosted Tesseract.js OCR assets on build
    └── package.json
```

### Where data is stored
- **Browser-local mode (default static/Pages build):** everything is kept in this browser's `localStorage` under `paisa_local_db_v1`, scoped to the current origin. Passwords are hashed with PBKDF2-SHA256 via Web Crypto; statements never leave the device and nothing is uploaded. Clearing site data wipes that workspace, and data does not sync across browsers or devices.
- **Full-stack mode:** database at `backend/data/paisa.db` (SQLite), uploaded statements under `backend/data/uploads/` (randomised filenames, never served publicly), PBKDF2-SHA256 password hashes and JWT auth. `./reset-demo.sh` wipes and reseeds this backend workspace.
- Neither mode uses telemetry, bank logins or external AI calls.

For any non-local backend deployment: set a strong `JWT_SECRET` (see `backend/.env.example`), put the app behind HTTPS, add rate limiting, and move to PostgreSQL. Paisa is built as a local personal-finance app — each registered login has its own isolated data, and there is no team/workspace sharing yet.

---

## API overview

Interactive docs are at `/docs` when the server is running. Main groups:

| Prefix | Purpose |
|---|---|
| `/api/auth` | register, login, current user |
| `/api/accounts` | bank accounts |
| `/api/categories` | seeded categories |
| `/api/transactions` | list/filter/search, add, edit, delete |
| `/api/imports` | upload/preview, commit, cancel, history, sample CSV |
| `/api/splits` | splits, balances, settlements |
| `/api/dashboard` | monthly summary, categories, merchants, daily series |

In browser-local mode the frontend implements the same routes and response shapes against `localStorage` (see `frontend/src/lib/local/localApi.ts`), so pages and modals do not know which mode is active. Money is stored and returned as **integer paise** throughout (₹1,234.50 = `123450`); frontend formatting handles the rupee display.

---

## Deploy: GitHub Pages (static, browser-local)

The live site is fully static: **https://prabh-leen.github.io/expense-mangement/**

No backend, database or repository variable is required. Pushing to `main` triggers `.github/workflows/deploy-pages.yml`, which:

1. Installs and builds the frontend with Node 22 and `VITE_BASE_PATH=/expense-mangement/`. The prebuild step copies the self-hosted OCR worker, core and English model into `dist/ocr`.
2. Leaves `VITE_API_URL` unset (unless you explicitly add it as a repository variable), so the build uses the browser-local engine.
3. Copies `dist/index.html` to `dist/404.html` so React Router deep links work on Pages.
4. Uploads and deploys the static artifact to GitHub Pages.

Manual production build:

```bash
cd frontend
VITE_BASE_PATH=/expense-mangement/ npm run build
```

The build output in `frontend/dist` can be hosted on any static host. Because data lives in the visitor's browser, each device/browser gets its own workspace; use **Explore the demo workspace** to seed the three-month sample data (or register a fresh account).

### Optional: hosted API mode

The FastAPI backend is still included if you prefer server-side storage. The repo contains `backend/Dockerfile` and a Render Blueprint (`render.yaml`). To point the Pages site at it, create a repository variable:

| Name | Value |
|---|---|
| `VITE_API_URL` | Your backend URL, e.g. `https://paisa-api.onrender.com` (no trailing slash) |

The workflow then builds against `${VITE_API_URL}/api/...` instead of the in-browser engine. On Render, the free plan uses ephemeral storage, so accounts and imports reset on restart unless you add a persistent disk at `/app/data` (paid) or provide an external PostgreSQL `DATABASE_URL`. If hosting elsewhere, set `CORS_ORIGINS=https://prabh-leen.github.io` and a strong `JWT_SECRET`. Removing the variable and redeploying switches back to browser-local mode.

---

## Known limitations & good next steps

- **Browser-local storage is per-browser and finite.** Workspaces live in `localStorage` (typically a ~5 MB budget per origin), so very large transaction/import histories can hit quota limits. There is no cloud sync, backup or multi-device sharing in static mode; clearing browser storage erases that workspace. Export/backup and IndexedDB storage would be sensible next steps.
- **Scanned/image-only PDF statements** work in browser-local mode via in-browser OCR, but OCR is English-only and depends on scan quality: low-resolution, skewed, handwritten or noisy scans can misread dates, amounts or merchants. Always check the review screen before importing. OCR is not run in hosted-API mode. CSV/XLSX are the most reliable; PDF layouts vary by bank, so complex layouts may still need a CSV/XLSX export.
- Budgets, recurring-expense detection, receipt capture, multi-currency, and account editing/deletion are not included yet.
- Authentication is local email/password; there is no password reset or email verification flow.
- In full-stack mode, state is stored in SQLite with `create_all` (no migration tool configured). The schema avoids SQLite-only types, so moving to PostgreSQL is straightforward.
# expense-mangement
