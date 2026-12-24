import type {
  AuthResponse,
  Balances,
  BankAccount,
  Category,
  Dashboard,
  ImportCommitResult,
  ImportPreview,
  ImportRecord,
  ImportRow,
  PersonBalance,
  Settlement,
  Split,
  Transaction,
  TransactionList,
  TransactionType,
  User,
} from "../types";
import { ApiError } from "../apiError";
import {
  categorize,
  categoriesByName,
  normalizeText,
  rememberRule,
  seedUserDefaults,
  transactionTypeFor,
} from "./categorizer";
import { seedDemo } from "./demo";
import {
  buildSampleStatementCsv,
  MAX_UPLOAD_BYTES,
  parseStatement,
  StatementParseError,
  SUPPORTED_EXTENSIONS,
} from "./parser";
import {
  addDays,
  canonicalPerson,
  cleanDescription,
  currentMonth,
  hashPassword,
  loadDb,
  monthBounds,
  monthKey,
  nextId,
  nowIso,
  parseIsoDate,
  saveDb,
  sha256Hex,
  shiftMonth,
  todayIso,
  verifyPassword,
  type DbAccount,
  type DbCategory,
  type DbImport,
  type DbSplit,
  type DbTransaction,
  type DbUser,
  type Direction,
  type LocalDb,
  type PendingRow,
} from "./store";

export { buildSampleStatementCsv };

export interface LocalRequestOptions {
  method?: string;
  body?: unknown;
  formData?: FormData;
  signal?: AbortSignal;
  onProgress?: (message: string) => void;
}

const TOKEN_KEY = "paisa_token";
const RESERVED_SPLIT_NAMES = new Set(["me", "you", "myself", "self"]);

function tokenFor(userId: number): string {
  return `local.${userId}`;
}

function currentToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function userFromToken(db: LocalDb): DbUser {
  const token = currentToken();
  if (!token || !token.startsWith("local.")) {
    throw new ApiError("Your session has expired. Please sign in again.", 401);
  }
  const userId = Number(token.slice("local.".length));
  const user = db.users.find((item) => item.id === userId);
  if (!user) throw new ApiError("Your session has expired. Please sign in again.", 401);
  return user;
}

function userOut(user: DbUser): User {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    created_at: user.created_at,
  };
}

function categoryOut(category: DbCategory): Category {
  return {
    id: category.id,
    name: category.name,
    kind: category.kind,
    color: category.color,
  };
}

function accountOut(account: DbAccount): BankAccount {
  return {
    id: account.id,
    name: account.name,
    bank_name: account.bank_name,
    account_last4: account.account_last4,
    created_at: account.created_at,
  };
}

function findCategory(db: LocalDb, userId: number, categoryId: number): DbCategory | undefined {
  return db.categories.find((category) => category.id === categoryId && category.user_id === userId);
}

function findAccount(db: LocalDb, userId: number, accountId: number): DbAccount | undefined {
  return db.accounts.find((account) => account.id === accountId && account.user_id === userId);
}

function splitForTransaction(db: LocalDb, transactionId: number): DbSplit | undefined {
  return db.splits.find((split) => split.transaction_id === transactionId);
}

function transactionOut(db: LocalDb, txn: DbTransaction): Transaction {
  const category = db.categories.find((item) => item.id === txn.category_id);
  const account = db.accounts.find((item) => item.id === txn.account_id);
  const split = splitForTransaction(db, txn.id);
  let splitInfo: Transaction["split"] = null;
  if (split) {
    const myShare = split.shares
      .filter((share) => share.is_me)
      .reduce((sum, share) => sum + share.share_paise, 0);
    splitInfo = {
      id: split.id,
      total_paise: split.total_paise,
      my_share_paise: myShare,
      others_total_paise: split.total_paise - myShare,
    };
  }
  return {
    id: txn.id,
    date: txn.date,
    description_raw: txn.description_raw,
    description_clean: txn.description_clean,
    merchant: txn.merchant,
    amount_paise: txn.amount_paise,
    direction: txn.direction,
    transaction_type: txn.transaction_type,
    category: category
      ? categoryOut(category)
      : { id: 0, name: "Uncategorized", kind: "expense", color: "#94A3B8" },
    is_excluded: txn.is_excluded,
    is_manual: txn.is_manual,
    account_id: txn.account_id,
    account_name: account?.name ?? "",
    split: splitInfo,
    created_at: txn.created_at,
  };
}

function splitOut(db: LocalDb, split: DbSplit): Split {
  const txn = db.transactions.find((item) => item.id === split.transaction_id);
  const category = txn ? db.categories.find((item) => item.id === txn.category_id) : undefined;
  const myShare = split.shares
    .filter((share) => share.is_me)
    .reduce((sum, share) => sum + share.share_paise, 0);
  return {
    id: split.id,
    transaction_id: split.transaction_id,
    transaction_date: txn?.date ?? "",
    merchant: txn?.merchant ?? "",
    description: txn?.description_clean ?? "",
    category_name: category?.name ?? "",
    category_color: category?.color ?? "#94A3B8",
    total_paise: split.total_paise,
    note: split.note,
    shares: split.shares.map((share) => ({
      id: share.id,
      member_name: share.member_name,
      is_me: share.is_me,
      share_paise: share.share_paise,
    })),
    my_share_paise: myShare,
    others_total_paise: split.total_paise - myShare,
    created_at: split.created_at,
  };
}

function importOut(db: LocalDb, record: DbImport): ImportRecord {
  const account = db.accounts.find((item) => item.id === record.account_id);
  return {
    id: record.id,
    account_id: record.account_id,
    account_name: account?.name ?? "",
    filename: record.filename,
    file_type: record.file_type,
    bank_name: record.bank_name,
    status: record.status,
    row_count: record.row_count,
    debit_count: record.debit_count,
    credit_count: record.credit_count,
    imported_count: record.imported_count,
    skipped_count: record.skipped_count,
    duplicate_count: record.duplicate_count,
    total_debit_paise: record.total_debit_paise,
    total_credit_paise: record.total_credit_paise,
    error_message: record.error_message,
    created_at: record.created_at,
    committed_at: record.committed_at,
  };
}

function publicRow(row: PendingRow): ImportRow {
  return {
    row_index: row.row_index,
    date: row.date,
    description_raw: row.description_raw,
    description_clean: row.description_clean,
    merchant: row.merchant,
    amount_paise: row.amount_paise,
    direction: row.direction,
    category_id: row.category_id,
    category_name: row.category_name,
    category_color: row.category_color,
    transaction_type: row.transaction_type,
    is_excluded: row.is_excluded,
    duplicate: row.duplicate,
  };
}

function importPreviewOut(db: LocalDb, record: DbImport, parser: string | null): ImportPreview {
  return {
    ...importOut(db, record),
    rows: (record.pending_rows ?? []).map(publicRow),
    parser,
  };
}

function settlementOut(settlement: {
  id: number;
  person_name: string;
  amount_paise: number;
  date: string;
  note: string;
  created_at: string;
}): Settlement {
  return {
    id: settlement.id,
    person_name: settlement.person_name,
    amount_paise: settlement.amount_paise,
    date: settlement.date,
    note: settlement.note,
    created_at: settlement.created_at,
  };
}

function computeBalances(db: LocalDb, userId: number): Omit<Balances, "settlements"> & {
  settlements: Settlement[];
} {
  const splits = db.splits.filter((split) => split.user_id === userId);
  const settlements = db.settlements
    .filter((settlement) => settlement.user_id === userId)
    .sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1));

  const owed = new Map<string, number>();
  const settled = new Map<string, number>();
  const displayNames = new Map<string, string>();
  let totalSplit = 0;
  let totalMyShare = 0;
  let totalOthers = 0;

  for (const split of splits) {
    totalSplit += split.total_paise;
    let myShare = 0;
    for (const share of split.shares) {
      if (share.is_me) {
        myShare += share.share_paise;
      } else {
        const key = share.member_name.toLowerCase();
        if (!displayNames.has(key)) displayNames.set(key, canonicalPerson(share.member_name));
        owed.set(key, (owed.get(key) ?? 0) + share.share_paise);
      }
    }
    totalMyShare += myShare;
    totalOthers += split.total_paise - myShare;
  }

  let totalSettled = 0;
  for (const settlement of settlements) {
    const key = settlement.person_name.toLowerCase();
    if (!displayNames.has(key)) displayNames.set(key, canonicalPerson(settlement.person_name));
    settled.set(key, (settled.get(key) ?? 0) + settlement.amount_paise);
    totalSettled += settlement.amount_paise;
  }

  const people: PersonBalance[] = [];
  for (const [key, name] of displayNames.entries()) {
    const owedPaise = owed.get(key) ?? 0;
    const settledPaise = settled.get(key) ?? 0;
    if (owedPaise === 0 && settledPaise === 0) continue;
    people.push({
      person_name: name,
      owed_paise: owedPaise,
      settled_paise: settledPaise,
      balance_paise: owedPaise - settledPaise,
    });
  }
  people.sort((a, b) => {
    if (b.balance_paise !== a.balance_paise) return b.balance_paise - a.balance_paise;
    return a.person_name < b.person_name ? -1 : a.person_name > b.person_name ? 1 : 0;
  });

  return {
    total_outstanding_paise: people.reduce((sum, p) => sum + Math.max(p.balance_paise, 0), 0),
    total_split_paise: totalSplit,
    total_my_share_paise: totalMyShare,
    total_others_share_paise: totalOthers,
    total_settled_paise: totalSettled,
    people,
    settlements: settlements.map(settlementOut),
  };
}

function parseJsonBody<T>(options: LocalRequestOptions): T {
  return (options.body ?? {}) as T;
}

function availableMonths(db: LocalDb, userId: number): string[] {
  const months = new Set<string>();
  for (const txn of db.transactions) {
    if (txn.user_id === userId) months.add(monthKey(parseIsoDate(txn.date)));
  }
  months.add(currentMonth());
  return Array.from(months).sort().reverse();
}

async function ensureSeed(db: LocalDb): Promise<void> {
  if (db.users.length === 0) {
    await seedDemo(db);
    saveDb(db);
  }
}

function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function formatInrBackend(paise: number): string {
  const rupees = paise / 100;
  if (paise % 100 === 0) return `₹${Math.round(rupees).toLocaleString("en-US")}`;
  return `₹${rupees.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function prepareShares(
  totalPaise: number,
  shares: Array<{ member_name: string; share_paise: number }>,
): { shares: Array<{ member_name: string; is_me: boolean; share_paise: number }>; myShare: number } {
  const seen = new Set<string>();
  const prepared: Array<{ member_name: string; is_me: boolean; share_paise: number }> = [];
  let othersTotal = 0;

  for (const share of shares) {
    const name = canonicalPerson(share.member_name);
    if (!name) throw new ApiError("Each member needs a name.", 400);
    const key = name.toLowerCase();
    if (RESERVED_SPLIT_NAMES.has(key)) {
      throw new ApiError(
        "Add only the people you are splitting with. Your share is calculated automatically.",
        400,
      );
    }
    if (seen.has(key)) throw new ApiError(`${name} is listed more than once.`, 400);
    seen.add(key);
    if (share.share_paise <= 0) {
      throw new ApiError("Each person's share must be more than zero.", 400);
    }
    othersTotal += share.share_paise;
    prepared.push({ member_name: name, is_me: false, share_paise: share.share_paise });
  }

  const myShare = totalPaise - othersTotal;
  if (myShare <= 0) {
    throw new ApiError("Friends' shares must add up to less than the total bill.", 400);
  }
  prepared.push({ member_name: "You", is_me: true, share_paise: myShare });
  return { shares: prepared, myShare };
}

function aggregateTransactions(db: LocalDb, transactions: DbTransaction[]) {
  const categoryTotals = new Map<
    number,
    {
      category_id: number;
      name: string;
      color: string;
      amount_paise: number;
      transaction_count: number;
      percentage: number;
    }
  >();
  const merchantTotals = new Map<
    string,
    {
      merchant: string;
      category_name: string;
      category_color: string;
      amount_paise: number;
      transaction_count: number;
      percentage: number;
    }
  >();
  const dailyTotals = new Map<string, number>();

  let totalIncome = 0;
  let splitRecovered = 0;
  let expenseCount = 0;
  let uncategorisedCount = 0;

  for (const txn of transactions) {
    if (txn.is_excluded || txn.transaction_type === "transfer") continue;
    const category = db.categories.find((item) => item.id === txn.category_id);
    const categoryName = category?.name ?? "Uncategorized";
    const categoryColor = category?.color ?? "#94A3B8";

    if (txn.transaction_type === "income") {
      totalIncome += txn.amount_paise;
      continue;
    }

    let effective: number;
    let isExpense: boolean;
    if (txn.transaction_type === "refund") {
      effective = -txn.amount_paise;
      isExpense = false;
    } else {
      const split = splitForTransaction(db, txn.id);
      const othersShare = split
        ? split.shares.filter((share) => !share.is_me).reduce((sum, share) => sum + share.share_paise, 0)
        : 0;
      effective = txn.amount_paise - othersShare;
      splitRecovered += othersShare;
      if (effective <= 0) continue;
      isExpense = true;
      expenseCount += 1;
      if (categoryName === "Uncategorized") uncategorisedCount += 1;
    }

    let cat = categoryTotals.get(txn.category_id);
    if (!cat) {
      cat = {
        category_id: txn.category_id,
        name: categoryName,
        color: categoryColor,
        amount_paise: 0,
        transaction_count: 0,
        percentage: 0,
      };
      categoryTotals.set(txn.category_id, cat);
    }
    cat.amount_paise += effective;
    if (isExpense) cat.transaction_count += 1;

    const merchantKey = `${txn.merchant.toLowerCase()}|${txn.category_id}`;
    let merchant = merchantTotals.get(merchantKey);
    if (!merchant) {
      merchant = {
        merchant: txn.merchant,
        category_name: categoryName,
        category_color: categoryColor,
        amount_paise: 0,
        transaction_count: 0,
        percentage: 0,
      };
      merchantTotals.set(merchantKey, merchant);
    }
    merchant.amount_paise += effective;
    if (isExpense) merchant.transaction_count += 1;

    dailyTotals.set(txn.date, (dailyTotals.get(txn.date) ?? 0) + effective);
  }

  const categories = Array.from(categoryTotals.values())
    .filter((category) => category.amount_paise > 0)
    .sort((a, b) => {
      if (b.amount_paise !== a.amount_paise) return b.amount_paise - a.amount_paise;
      return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    });
  const totalSpent = categories.reduce((sum, category) => sum + category.amount_paise, 0);
  for (const category of categories) {
    category.percentage = totalSpent
      ? Math.round((category.amount_paise / totalSpent) * 1000) / 10
      : 0;
  }

  const merchants = Array.from(merchantTotals.values())
    .filter((merchant) => merchant.amount_paise > 0)
    .sort((a, b) => {
      if (b.amount_paise !== a.amount_paise) return b.amount_paise - a.amount_paise;
      return a.merchant < b.merchant ? -1 : a.merchant > b.merchant ? 1 : 0;
    })
    .slice(0, 6);
  for (const merchant of merchants) {
    merchant.percentage = totalSpent
      ? Math.round((merchant.amount_paise / totalSpent) * 1000) / 10
      : 0;
  }

  return {
    total_spent_paise: totalSpent,
    total_income_paise: totalIncome,
    net_paise: totalIncome - totalSpent,
    transaction_count: expenseCount,
    split_recovered_paise: splitRecovered,
    uncategorised_count: uncategorisedCount,
    categories,
    merchants,
    daily_totals: dailyTotals,
  };
}

function monthTransactions(db: LocalDb, userId: number, start: string, endExclusive: string): DbTransaction[] {
  return db.transactions
    .filter((txn) => txn.user_id === userId && txn.date >= start && txn.date < endExclusive)
    .sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1));
}

async function handle(
  pathWithQuery: string,
  options: LocalRequestOptions,
): Promise<unknown> {
  if (options.signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");

  const url = new URL(pathWithQuery, "http://local");
  const path = url.pathname;
  const method = options.method ?? (options.body !== undefined || options.formData ? "POST" : "GET");
  const db = loadDb();
  await ensureSeed(db);

  // Public auth routes
  if (path === "/auth/register" && method === "POST") {
    const payload = parseJsonBody<{ name?: string; email?: string; password?: string }>(options);
    const name = (payload.name ?? "").trim().replace(/\s+/g, " ");
    const email = (payload.email ?? "").trim().toLowerCase();
    const password = payload.password ?? "";
    if (name.length < 2) throw new ApiError("Please enter your name", 400);
    if (!validateEmail(email)) throw new ApiError("Enter a valid email address.", 400);
    if (password.length < 8) throw new ApiError("Password must be at least 8 characters.", 400);
    if (db.users.some((user) => user.email.toLowerCase() === email)) {
      throw new ApiError("An account with this email already exists.", 409);
    }
    const user: DbUser = {
      id: nextId(db),
      name,
      email,
      password_hash: await hashPassword(password),
      created_at: nowIso(),
    };
    db.users.push(user);
    seedUserDefaults(db, user.id);
    saveDb(db);
    const response: AuthResponse = {
      access_token: tokenFor(user.id),
      token_type: "bearer",
      user: userOut(user),
    };
    return response;
  }

  if (path === "/auth/login" && method === "POST") {
    const payload = parseJsonBody<{ email?: string; password?: string }>(options);
    const email = (payload.email ?? "").trim().toLowerCase();
    const user = db.users.find((item) => item.email.toLowerCase() === email);
    if (!user || !(await verifyPassword(payload.password ?? "", user.password_hash))) {
      throw new ApiError("Incorrect email or password.", 401);
    }
    const response: AuthResponse = {
      access_token: tokenFor(user.id),
      token_type: "bearer",
      user: userOut(user),
    };
    return response;
  }

  const user = userFromToken(db);

  if (path === "/auth/me" && method === "GET") {
    return userOut(user);
  }

  if (path === "/categories" && method === "GET") {
    return db.categories
      .filter((category) => category.user_id === user.id)
      .sort((a, b) => (a.sort_order === b.sort_order ? a.id - b.id : a.sort_order - b.sort_order))
      .map(categoryOut);
  }

  if (path === "/accounts" && method === "GET") {
    return db.accounts
      .filter((account) => account.user_id === user.id)
      .sort((a, b) => a.id - b.id)
      .map(accountOut);
  }

  if (path === "/accounts" && method === "POST") {
    const payload = parseJsonBody<{ name?: string; bank_name?: string; account_last4?: string | null }>(options);
    const name = (payload.name ?? "").trim().replace(/\s+/g, " ");
    const bankName = (payload.bank_name ?? "").trim().replace(/\s+/g, " ");
    if (name.length < 2) throw new ApiError("Account name is too short.", 400);
    if (bankName.length < 2) throw new ApiError("Bank name is too short.", 400);
    let last4: string | null = null;
    if (payload.account_last4 !== null && payload.account_last4 !== undefined) {
      const cleaned = String(payload.account_last4).trim();
      if (cleaned) {
        if (!/^\d{4}$/.test(cleaned)) {
          throw new ApiError("Last 4 digits must be exactly 4 numbers", 400);
        }
        last4 = cleaned;
      }
    }
    const account: DbAccount = {
      id: nextId(db),
      user_id: user.id,
      name,
      bank_name: bankName,
      account_last4: last4,
      created_at: nowIso(),
    };
    db.accounts.push(account);
    saveDb(db);
    return accountOut(account);
  }

  if (path === "/transactions" && method === "GET") {
    const params = url.searchParams;
    const month = params.get("month");
    const categoryIdText = params.get("category_id");
    const categoryId = categoryIdText ? Number(categoryIdText) : null;
    const txnType = params.get("type");
    const needsCategory = params.get("needs_category") === "true";
    const search = params.get("search");
    const limit = Math.min(500, Math.max(1, Number(params.get("limit") ?? 100) || 100));
    const offset = Math.max(0, Number(params.get("offset") ?? 0) || 0);

    let start: string | null = null;
    let nextStart: string | null = null;
    if (month) {
      try {
        const bounds = monthBounds(month);
        start = bounds.start;
        nextStart = bounds.nextStart;
      } catch (error) {
        throw new ApiError((error as Error).message, 400);
      }
    }
    if (txnType && !["expense", "income", "transfer", "refund"].includes(txnType)) {
      throw new ApiError("Invalid transaction type filter.", 400);
    }

    const needle = search?.trim().toLowerCase() ?? "";
    const matches = db.transactions.filter((txn) => {
      if (txn.user_id !== user.id) return false;
      if (start && nextStart && !(txn.date >= start && txn.date < nextStart)) return false;
      if (categoryId !== null && txn.category_id !== categoryId) return false;
      if (txnType && txn.transaction_type !== txnType) return false;
      if (needsCategory) {
        const category = db.categories.find((item) => item.id === txn.category_id);
        if (category?.name !== "Uncategorized") return false;
      }
      if (needle) {
        const haystack = `${txn.merchant}\n${txn.description_clean}\n${txn.description_raw}`.toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });
    matches.sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1));
    const result: TransactionList = {
      items: matches.slice(offset, offset + limit).map((txn) => transactionOut(db, txn)),
      total: matches.length,
      limit,
      offset,
      months: availableMonths(db, user.id),
    };
    return result;
  }

  if (path === "/transactions" && method === "POST") {
    const payload = parseJsonBody<{
      account_id?: number | null;
      date?: string;
      description?: string;
      merchant?: string | null;
      amount_paise?: number;
      direction?: Direction;
      category_id?: number;
      is_excluded?: boolean | null;
    }>(options);
    if (!payload.description || payload.description.trim().length < 2) {
      throw new ApiError("Description is too short", 400);
    }
    if (!payload.date) throw new ApiError("Choose a date.", 400);
    if (!payload.amount_paise || payload.amount_paise <= 0) {
      throw new ApiError("Enter a valid amount greater than zero.", 400);
    }
    if (payload.direction !== "debit" && payload.direction !== "credit") {
      throw new ApiError("Choose debit or credit.", 400);
    }
    const category = findCategory(db, user.id, Number(payload.category_id));
    if (!category) throw new ApiError("Choose a valid category.", 400);

    let account: DbAccount | undefined;
    if (payload.account_id !== null && payload.account_id !== undefined) {
      account = findAccount(db, user.id, payload.account_id);
      if (!account) throw new ApiError("Choose a valid account.", 400);
    } else {
      account = db.accounts
        .filter((item) => item.user_id === user.id)
        .sort((a, b) => a.id - b.id)[0];
      if (!account) {
        account = {
          id: nextId(db),
          user_id: user.id,
          name: "Primary Account",
          bank_name: "Manual Entries",
          account_last4: null,
          created_at: nowIso(),
        };
        db.accounts.push(account);
      }
    }

    const categories = categoriesByName(db, user.id);
    const suggestion = categorize(db, user.id, payload.description, payload.direction, categories);
    const merchant = (payload.merchant ?? "").trim() || suggestion.merchant;
    const typed = transactionTypeFor(category, payload.direction);
    const isExcluded = payload.is_excluded ?? typed.isExcluded;
    const txn: DbTransaction = {
      id: nextId(db),
      user_id: user.id,
      account_id: account.id,
      import_id: null,
      date: payload.date,
      description_raw: payload.description,
      description_clean: cleanDescription(payload.description),
      merchant,
      amount_paise: payload.amount_paise,
      direction: payload.direction,
      transaction_type: typed.transactionType,
      category_id: category.id,
      is_excluded: isExcluded,
      is_manual: true,
      dedupe_hash: `manual:${crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)}`,
      created_at: nowIso(),
    };
    db.transactions.push(txn);
    saveDb(db);
    return transactionOut(db, txn);
  }

  const txnMatch = path.match(/^\/transactions\/(\d+)$/);
  if (txnMatch) {
    const txnId = Number(txnMatch[1]);
    const txn = db.transactions.find((item) => item.id === txnId && item.user_id === user.id);
    if (!txn) throw new ApiError("Transaction not found.", 404);

    if (method === "PATCH") {
      const payload = parseJsonBody<{
        category_id?: number | null;
        merchant?: string | null;
        is_excluded?: boolean | null;
        remember?: boolean;
      }>(options);
      const has = (key: string) => Object.prototype.hasOwnProperty.call(payload, key);
      let category = db.categories.find((item) => item.id === txn.category_id);
      if (has("category_id") && payload.category_id !== null && payload.category_id !== undefined) {
        const nextCategory = findCategory(db, user.id, payload.category_id);
        if (!nextCategory) throw new ApiError("Choose a valid category.", 400);
        if (nextCategory.id !== txn.category_id) {
          txn.category_id = nextCategory.id;
          const typed = transactionTypeFor(nextCategory, txn.direction);
          txn.transaction_type = typed.transactionType;
          txn.is_excluded = typed.isExcluded;
        }
        category = nextCategory;
      }
      if (has("merchant") && payload.merchant !== null && payload.merchant !== undefined) {
        const cleaned = payload.merchant.trim();
        if (!cleaned) throw new ApiError("Merchant name cannot be empty.", 400);
        txn.merchant = cleaned;
      }
      if (has("is_excluded") && payload.is_excluded !== null && payload.is_excluded !== undefined) {
        txn.is_excluded = payload.is_excluded;
      }
      if (payload.remember && (has("category_id") || has("merchant")) && category) {
        rememberRule(db, user.id, txn.description_clean, txn.merchant, category);
      }
      saveDb(db);
      return transactionOut(db, txn);
    }

    if (method === "DELETE") {
      db.transactions = db.transactions.filter((item) => item.id !== txnId);
      db.splits = db.splits.filter((split) => split.transaction_id !== txnId);
      saveDb(db);
      return undefined;
    }
  }

  if (path === "/imports" && method === "GET") {
    return db.imports
      .filter((record) => record.user_id === user.id)
      .sort((a, b) => (a.created_at === b.created_at ? b.id - a.id : a.created_at < b.created_at ? 1 : -1))
      .map((record) => importOut(db, record));
  }

  if (path === "/imports/upload" && method === "POST") {
    const form = options.formData;
    if (!form) throw new ApiError("Choose a statement file first.", 400);
    const file = form.get("file");
    const accountId = Number(form.get("account_id"));
    const password = String(form.get("password") ?? "");
    if (!(file instanceof File)) throw new ApiError("Choose a statement file first.", 400);
    const account = findAccount(db, user.id, accountId);
    if (!account) throw new ApiError("Choose a valid bank account.", 400);
    const filename = file.name.split(/[\\/]/).pop()?.slice(0, 200) ?? "statement";
    const extension = filename.includes(".") ? filename.split(".").pop()!.toLowerCase() : "";
    if (!SUPPORTED_EXTENSIONS.has(extension)) {
      throw new ApiError("Unsupported file type. Upload a CSV, XLSX or PDF bank statement.", 400);
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new ApiError("The file is larger than the 10 MB upload limit.", 413);
    }
    if (file.size === 0) throw new ApiError("The uploaded file is empty.", 400);

    let result;
    try {
      result = await parseStatement(
        await file.arrayBuffer(),
        filename,
        password || null,
        options.onProgress,
      );
    } catch (error) {
      if (error instanceof StatementParseError) throw new ApiError(error.message, 400);
      throw error;
    }

    const categories = categoriesByName(db, user.id);
    const existingHashes = new Set(db.transactions.filter((t) => t.user_id === user.id).map((t) => t.dedupe_hash));
    const occurrences = new Map<string, number>();
    const pending: PendingRow[] = [];
    for (let index = 0; index < result.rows.length; index += 1) {
      const row = result.rows[index];
      const normalized = normalizeText(row.description).slice(0, 180);
      const base = `acc${account.id}|${row.date}|${row.direction}|${row.amount_paise}|${normalized}`;
      const occurrence = occurrences.get(base) ?? 0;
      occurrences.set(base, occurrence + 1);
      const dedupeHash = await sha256Hex(`${base}|${occurrence}`);
      const suggestion = categorize(db, user.id, row.description, row.direction, categories);
      const category = suggestion.category;
      pending.push({
        row_index: index,
        date: row.date,
        description_raw: row.description,
        description_clean: cleanDescription(row.description),
        merchant: suggestion.merchant,
        amount_paise: row.amount_paise,
        direction: row.direction,
        category_id: category.id,
        category_name: category.name,
        category_color: category.color,
        transaction_type: suggestion.transaction_type,
        is_excluded: Boolean(suggestion.is_excluded),
        dedupe_hash: dedupeHash,
        duplicate: existingHashes.has(dedupeHash),
      });
    }

    const record: DbImport = {
      id: nextId(db),
      user_id: user.id,
      account_id: account.id,
      filename,
      file_type: extension,
      bank_name: result.bank_name ?? account.bank_name,
      status: "review",
      row_count: pending.length,
      debit_count: pending.filter((row) => row.direction === "debit").length,
      credit_count: pending.filter((row) => row.direction === "credit").length,
      imported_count: 0,
      skipped_count: 0,
      duplicate_count: pending.filter((row) => row.duplicate).length,
      total_debit_paise: pending
        .filter((row) => row.direction === "debit")
        .reduce((sum, row) => sum + row.amount_paise, 0),
      total_credit_paise: pending
        .filter((row) => row.direction === "credit")
        .reduce((sum, row) => sum + row.amount_paise, 0),
      error_message: null,
      pending_rows: pending,
      created_at: nowIso(),
      committed_at: null,
    };
    db.imports.push(record);
    saveDb(db);
    return importPreviewOut(db, record, result.parser);
  }

  const importGet = path.match(/^\/imports\/(\d+)$/);
  if (importGet && method === "GET") {
    const record = db.imports.find(
      (item) => item.id === Number(importGet[1]) && item.user_id === user.id,
    );
    if (!record) throw new ApiError("Import not found.", 404);
    return importPreviewOut(db, record, null);
  }

  const importCommit = path.match(/^\/imports\/(\d+)\/commit$/);
  if (importCommit && method === "POST") {
    const record = db.imports.find(
      (item) => item.id === Number(importCommit[1]) && item.user_id === user.id,
    );
    if (!record) throw new ApiError("Import not found.", 404);
    if (record.status !== "review") throw new ApiError("This import has already been processed.", 409);
    const pending = record.pending_rows ?? [];
    if (pending.length === 0) throw new ApiError("This import has no rows to confirm.", 400);

    const payload = parseJsonBody<{
      row_indexes?: number[] | null;
      overrides?: Array<{
        row_index: number;
        category_id?: number | null;
        merchant?: string | null;
        is_excluded?: boolean | null;
      }>;
    }>(options);
    const availableIndexes = new Set(pending.map((row) => row.row_index));
    let selectedIndexes: Set<number>;
    if (payload.row_indexes === null || payload.row_indexes === undefined) {
      selectedIndexes = new Set(availableIndexes);
    } else {
      selectedIndexes = new Set(payload.row_indexes);
      if (selectedIndexes.size === 0) {
        throw new ApiError("Select at least one transaction to import.", 400);
      }
      for (const index of selectedIndexes) {
        if (!availableIndexes.has(index)) {
          throw new ApiError("Some selected rows are not part of this import.", 400);
        }
      }
    }

    const overridesByRow = new Map<number, NonNullable<typeof payload.overrides>[number]>();
    for (const override of payload.overrides ?? []) {
      if (!availableIndexes.has(override.row_index)) {
        throw new ApiError("An override refers to an unknown row.", 400);
      }
      overridesByRow.set(override.row_index, override);
    }

    const categoryById = new Map(
      db.categories.filter((category) => category.user_id === user.id).map((category) => [category.id, category]),
    );
    const existingHashes = new Set(
      db.transactions.filter((txn) => txn.user_id === user.id).map((txn) => txn.dedupe_hash),
    );

    let importedCount = 0;
    let skippedCount = 0;
    let debitCount = 0;
    let creditCount = 0;
    let totalDebit = 0;
    let totalCredit = 0;

    for (const row of pending) {
      if (!selectedIndexes.has(row.row_index)) continue;
      const override = overridesByRow.get(row.row_index);
      const originalCategory = categoryById.get(row.category_id);
      let category = originalCategory;
      if (override?.category_id !== null && override?.category_id !== undefined) {
        const overrideCategory = categoryById.get(override.category_id);
        if (!overrideCategory) throw new ApiError("An override has an invalid category.", 400);
        category = overrideCategory;
      }
      if (!category) throw new ApiError("A category in this import is no longer available.", 400);

      let merchant = row.merchant;
      if (override?.merchant) merchant = override.merchant.trim() || merchant;

      let transactionType: TransactionType = row.transaction_type;
      let isExcluded = Boolean(row.is_excluded);
      if (originalCategory && category.id !== originalCategory.id) {
        const typed = transactionTypeFor(category, row.direction);
        transactionType = typed.transactionType;
        isExcluded = typed.isExcluded;
      }
      if (override?.is_excluded !== null && override?.is_excluded !== undefined) {
        isExcluded = override.is_excluded;
      }

      if (existingHashes.has(row.dedupe_hash)) {
        skippedCount += 1;
        continue;
      }

      const amount = Math.trunc(row.amount_paise);
      const txn: DbTransaction = {
        id: nextId(db),
        user_id: user.id,
        account_id: record.account_id,
        import_id: record.id,
        date: row.date,
        description_raw: row.description_raw,
        description_clean: row.description_clean,
        merchant,
        amount_paise: amount,
        direction: row.direction,
        transaction_type: transactionType,
        category_id: category.id,
        is_excluded: isExcluded,
        is_manual: false,
        dedupe_hash: row.dedupe_hash,
        created_at: nowIso(),
      };
      db.transactions.push(txn);
      existingHashes.add(row.dedupe_hash);
      importedCount += 1;
      if (row.direction === "debit") {
        debitCount += 1;
        totalDebit += amount;
      } else {
        creditCount += 1;
        totalCredit += amount;
      }
    }

    record.status = "completed";
    record.pending_rows = [];
    record.imported_count = importedCount;
    record.skipped_count = skippedCount;
    record.duplicate_count = skippedCount;
    record.row_count = importedCount;
    record.debit_count = debitCount;
    record.credit_count = creditCount;
    record.total_debit_paise = totalDebit;
    record.total_credit_paise = totalCredit;
    record.committed_at = nowIso();
    record.error_message = null;
    saveDb(db);
    const result: ImportCommitResult = {
      imported_count: importedCount,
      skipped_count: skippedCount,
      import_record: importOut(db, record),
    };
    return result;
  }

  const importCancel = path.match(/^\/imports\/(\d+)\/cancel$/);
  if (importCancel && method === "POST") {
    const record = db.imports.find(
      (item) => item.id === Number(importCancel[1]) && item.user_id === user.id,
    );
    if (!record) throw new ApiError("Import not found.", 404);
    if (record.status !== "review") {
      throw new ApiError("Only imports awaiting review can be cancelled.", 409);
    }
    record.status = "cancelled";
    record.pending_rows = [];
    record.committed_at = nowIso();
    saveDb(db);
    return importOut(db, record);
  }

  if (path === "/splits/balances" && method === "GET") {
    return computeBalances(db, user.id);
  }

  if (path === "/splits" && method === "GET") {
    return db.splits
      .filter((split) => split.user_id === user.id)
      .map((split) => ({ split, txn: db.transactions.find((t) => t.id === split.transaction_id) }))
      .sort((a, b) => {
        const aDate = a.txn?.date ?? "";
        const bDate = b.txn?.date ?? "";
        if (aDate === bDate) return b.split.id - a.split.id;
        return aDate < bDate ? 1 : -1;
      })
      .map(({ split }) => splitOut(db, split));
  }

  if (path === "/splits" && method === "POST") {
    const payload = parseJsonBody<{
      transaction_id?: number;
      note?: string;
      shares?: Array<{ member_name: string; share_paise: number }>;
    }>(options);
    const txn = db.transactions.find(
      (item) => item.id === Number(payload.transaction_id) && item.user_id === user.id,
    );
    if (!txn) throw new ApiError("Transaction not found.", 404);
    if (splitForTransaction(db, txn.id)) {
      throw new ApiError("This transaction has already been split.", 409);
    }
    if (txn.transaction_type !== "expense" || txn.is_excluded || txn.direction !== "debit") {
      throw new ApiError(
        "Only expense transactions can be split. Change the category first if needed.",
        400,
      );
    }
    const prepared = prepareShares(txn.amount_paise, payload.shares ?? []);
    const split: DbSplit = {
      id: nextId(db),
      user_id: user.id,
      transaction_id: txn.id,
      note: (payload.note ?? "").trim(),
      total_paise: txn.amount_paise,
      created_at: nowIso(),
      shares: prepared.shares.map((share) => ({ id: nextId(db), ...share })),
    };
    db.splits.push(split);
    saveDb(db);
    return splitOut(db, split);
  }

  if (path === "/splits/settlements" && method === "POST") {
    const payload = parseJsonBody<{
      person_name?: string;
      amount_paise?: number;
      date?: string;
      note?: string;
    }>(options);
    const person = canonicalPerson(payload.person_name ?? "");
    const balances = computeBalances(db, user.id);
    const match = balances.people.find(
      (item) => item.person_name.toLowerCase() === person.toLowerCase(),
    );
    if (!match || match.balance_paise <= 0) {
      throw new ApiError(`${person} doesn't have an outstanding balance.`, 400);
    }
    const amount = Number(payload.amount_paise);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new ApiError("Enter a valid amount greater than zero.", 400);
    }
    if (amount > match.balance_paise) {
      throw new ApiError(
        `That's more than ${person} owes. Outstanding balance is ${formatInrBackend(match.balance_paise)}.`,
        400,
      );
    }
    if (!payload.date) throw new ApiError("Choose a date.", 400);
    const settlement = {
      id: nextId(db),
      user_id: user.id,
      person_name: person,
      amount_paise: amount,
      date: payload.date,
      note: (payload.note ?? "").trim(),
      created_at: nowIso(),
    };
    db.settlements.push(settlement);
    saveDb(db);
    return settlementOut(settlement);
  }

  const deleteSettlement = path.match(/^\/splits\/settlements\/(\d+)$/);
  if (deleteSettlement && method === "DELETE") {
    const id = Number(deleteSettlement[1]);
    const exists = db.settlements.some((item) => item.id === id && item.user_id === user.id);
    if (!exists) throw new ApiError("Settlement not found.", 404);
    db.settlements = db.settlements.filter((item) => item.id !== id);
    saveDb(db);
    return undefined;
  }

  const splitMatch = path.match(/^\/splits\/(\d+)$/);
  if (splitMatch) {
    const splitId = Number(splitMatch[1]);
    const split = db.splits.find((item) => item.id === splitId && item.user_id === user.id);
    if (!split) throw new ApiError("Split not found.", 404);
    if (method === "PATCH") {
      const payload = parseJsonBody<{
        note?: string | null;
        shares?: Array<{ member_name: string; share_paise: number }> | null;
      }>(options);
      if (payload.note !== null && payload.note !== undefined) split.note = payload.note.trim();
      if (payload.shares !== null && payload.shares !== undefined) {
        const prepared = prepareShares(split.total_paise, payload.shares);
        split.shares = prepared.shares.map((share) => ({ id: nextId(db), ...share }));
      }
      saveDb(db);
      return splitOut(db, split);
    }
    if (method === "DELETE") {
      db.splits = db.splits.filter((item) => item.id !== splitId);
      saveDb(db);
      return undefined;
    }
  }

  if (path === "/dashboard" && method === "GET") {
    const today = todayIso();
    const current = currentMonth();
    const selectedMonth = url.searchParams.get("month") || current;
    let bounds;
    try {
      bounds = monthBounds(selectedMonth);
    } catch (error) {
      throw new ApiError((error as Error).message, 400);
    }
    const transactions = monthTransactions(db, user.id, bounds.start, bounds.nextStart);
    const aggregate = aggregateTransactions(db, transactions);

    const previousMonth = shiftMonth(selectedMonth, -1);
    const prevBounds = monthBounds(previousMonth);
    const prevTransactions = monthTransactions(db, user.id, prevBounds.start, prevBounds.nextStart);
    const prevAggregate = aggregateTransactions(db, prevTransactions);

    const seriesEnd = selectedMonth === current ? today : bounds.end;
    const daily: Dashboard["daily"] = [];
    let day = bounds.start;
    while (day <= seriesEnd) {
      daily.push({
        date: day,
        amount_paise: Math.max(0, aggregate.daily_totals.get(day) ?? 0),
      });
      day = addDays(day, 1);
    }

    const months = availableMonths(db, user.id);
    const balances = computeBalances(db, user.id);

    const dashboard: Dashboard = {
      month: selectedMonth,
      current_month: current,
      months,
      summary: {
        total_spent_paise: aggregate.total_spent_paise,
        total_income_paise: aggregate.total_income_paise,
        net_paise: aggregate.net_paise,
        transaction_count: aggregate.transaction_count,
        split_recovered_paise: aggregate.split_recovered_paise,
      },
      previous: {
        month: previousMonth,
        total_spent_paise: prevAggregate.total_spent_paise,
        total_income_paise: prevAggregate.total_income_paise,
        net_paise: prevAggregate.net_paise,
      },
      categories: aggregate.categories,
      merchants: aggregate.merchants,
      daily,
      recent_transactions: transactions.slice(0, 5).map((txn) => transactionOut(db, txn)),
      uncategorised_count: aggregate.uncategorised_count,
      owed_to_you_paise: balances.total_outstanding_paise,
    };
    return dashboard;
  }

  throw new ApiError(`Not found: ${method} ${path}`, 404);
}

export async function localRequest<T>(
  path: string,
  options: LocalRequestOptions = {},
): Promise<T> {
  if (options.signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
  return (await handle(path, options)) as T;
}
