# Paisa — your money, clearly

Paisa is a local-first expense manager built for Indian bank statements. Upload a CSV, Excel or PDF statement, get clean categorised transactions (Zepto → Groceries, Zomato → Food & Dining, CRED card payments → excluded transfers), see where the month went, and split shared bills without the awkward maths.

**Stack:** FastAPI + SQLAlchemy + SQLite on the backend, React + TypeScript + Vite + Tailwind CSS + Recharts on the frontend.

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

The start script installs dependencies if needed, builds the React app, starts FastAPI, and serves both the API and frontend from one port. In this workspace it uses the bundled toolchain under `.tools/node` and `uv` from `~/.local/bin`; on another machine you need **Python 3.12+**, **uv**, and **Node.js 20+**.

### Development mode

```bash
# terminal 1 — API with auto-reload
cd backend && uv run uvicorn app.main:app --reload --port 8000

# terminal 2 — Vite dev server with /api proxy
cd frontend && npm run dev
```

Frontend: http://localhost:5173 · API: http://localhost:8000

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
- **PDFs:** password-protected PDFs are supported (password is used only to open the file and never stored). Table extraction is tried first, then a best-effort text-line parser.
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
    │   └── lib/                 # API client, types, Indian currency/date formatting
    └── package.json
```

### Local data
- Database: `backend/data/paisa.db` (SQLite).
- Uploaded statements: `backend/data/uploads/` (randomised filenames, never served publicly).
- Passwords (app logins) are hashed with PBKDF2-SHA256; API auth uses JWTs.
- Statements never leave your machine. There is no telemetry, bank login or external AI call.

For any non-local deployment: set a strong `JWT_SECRET` (see `backend/.env.example`), put the app behind HTTPS, add rate limiting, and move to PostgreSQL. Paisa is built as a local personal-finance app — each registered login has its own isolated data, and there is no team/workspace sharing yet.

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

Money is stored and returned as **integer paise** throughout the API (₹1,234.50 = `123450`). Frontend formatting handles the rupee display.

---

## Deploy: GitHub Pages + hosted API

GitHub Pages serves static files, so the React app is deployed there while the FastAPI API runs separately (for example on Render).

### 1. Deploy the API

The repo includes a `backend/Dockerfile` and a Render Blueprint (`render.yaml`).

- Render: **New → Blueprint**, select this repository, and apply `render.yaml`. It creates the `paisa-api` service with a generated `JWT_SECRET` and CORS for `https://prabh-leen.github.io`.
- The free Render plan uses ephemeral storage, so accounts and imports reset when the service restarts or redeploys. For persistent data, add a Render disk mounted at `/app/data` (paid plan) or provide an external PostgreSQL `DATABASE_URL`.
- Note the public URL, for example `https://paisa-api.onrender.com`.
- If you host elsewhere, set `CORS_ORIGINS=https://prabh-leen.github.io` and a strong `JWT_SECRET`.

### 2. Point Pages at the API

In GitHub: **Settings → Secrets and variables → Actions → Variables → New repository variable**:

| Name | Value |
|---|---|
| `VITE_API_URL` | Your backend URL, e.g. `https://paisa-api.onrender.com` (no trailing slash) |

Then ensure **Settings → Pages → Build and deployment → Source** is **GitHub Actions**. Pushing to `main` triggers `.github/workflows/deploy-pages.yml`, which builds the frontend with `VITE_BASE_PATH=/expense-mangement/` and deploys it to `https://prabh-leen.github.io/expense-mangement/`.

For a manual production build:

```bash
cd frontend
VITE_BASE_PATH=/expense-mangement/ VITE_API_URL=https://your-api.example.com npm run build
```

The API URL is baked in at build time because Vite variables are public. The frontend calls `${VITE_API_URL}/api/...`; when `VITE_API_URL` is unset it falls back to same-origin `/api`, which is what `./start.sh` uses locally.

---

## Known limitations & good next steps

- **Scanned/image-only PDF statements** are not supported (no OCR yet). CSV/XLSX are the most reliable; PDF layouts vary by bank — always check the review screen.
- PDF text-line parsing is best-effort fallback; adding bank-specific PDF adapters (HDFC, ICICI, SBI, Axis, Kotak) would improve coverage.
- Budgets, recurring-expense detection, receipt capture, multi-currency, and account editing/deletion are not included yet.
- Authentication is local email/password; there is no password reset or email verification flow.
- State is stored in SQLite with `create_all` (no migration tool configured). The schema avoids SQLite-only types, so moving to PostgreSQL is straightforward.
# expense-mangement
