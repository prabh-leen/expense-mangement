export type Direction = "debit" | "credit";
export type TransactionType = "expense" | "income" | "transfer" | "refund";
export type CategoryKind = "expense" | "income" | "transfer";

export interface DbUser {
  id: number;
  name: string;
  email: string;
  password_hash: string;
  created_at: string;
}

export interface DbCategory {
  id: number;
  user_id: number;
  name: string;
  kind: CategoryKind;
  color: string;
  sort_order: number;
}

export interface DbAccount {
  id: number;
  user_id: number;
  name: string;
  bank_name: string;
  account_last4: string | null;
  created_at: string;
}

export interface PendingRow {
  row_index: number;
  date: string;
  description_raw: string;
  description_clean: string;
  merchant: string;
  amount_paise: number;
  direction: Direction;
  category_id: number;
  category_name: string;
  category_color: string;
  transaction_type: TransactionType;
  is_excluded: boolean;
  dedupe_hash: string;
  duplicate: boolean;
}

export interface DbTransaction {
  id: number;
  user_id: number;
  account_id: number;
  import_id: number | null;
  date: string;
  description_raw: string;
  description_clean: string;
  merchant: string;
  amount_paise: number;
  direction: Direction;
  transaction_type: TransactionType;
  category_id: number;
  is_excluded: boolean;
  is_manual: boolean;
  dedupe_hash: string;
  created_at: string;
}

export interface DbSplitShare {
  id: number;
  member_name: string;
  is_me: boolean;
  share_paise: number;
}

export interface DbSplit {
  id: number;
  user_id: number;
  transaction_id: number;
  note: string;
  total_paise: number;
  created_at: string;
  shares: DbSplitShare[];
}

export interface DbSettlement {
  id: number;
  user_id: number;
  person_name: string;
  amount_paise: number;
  date: string;
  note: string;
  created_at: string;
}

export interface DbImport {
  id: number;
  user_id: number;
  account_id: number;
  filename: string;
  file_type: string;
  bank_name: string | null;
  status: "review" | "completed" | "cancelled" | "failed";
  row_count: number;
  debit_count: number;
  credit_count: number;
  imported_count: number;
  skipped_count: number;
  duplicate_count: number;
  total_debit_paise: number;
  total_credit_paise: number;
  error_message: string | null;
  pending_rows: PendingRow[] | null;
  created_at: string;
  committed_at: string | null;
}

export interface DbRule {
  id: number;
  user_id: number;
  pattern: string;
  merchant: string;
  category_id: number;
  created_at: string;
}

export interface LocalDb {
  version: number;
  nextId: number;
  users: DbUser[];
  accounts: DbAccount[];
  categories: DbCategory[];
  transactions: DbTransaction[];
  splits: DbSplit[];
  settlements: DbSettlement[];
  imports: DbImport[];
  rules: DbRule[];
}

const DB_KEY = "paisa_local_db_v1";

export function emptyDb(): LocalDb {
  return {
    version: 1,
    nextId: 1,
    users: [],
    accounts: [],
    categories: [],
    transactions: [],
    splits: [],
    settlements: [],
    imports: [],
    rules: [],
  };
}

export function loadDb(): LocalDb {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) return emptyDb();
    const parsed = JSON.parse(raw) as Partial<LocalDb>;
    if (!parsed || typeof parsed !== "object") return emptyDb();
    return {
      ...emptyDb(),
      ...parsed,
      users: parsed.users ?? [],
      accounts: parsed.accounts ?? [],
      categories: parsed.categories ?? [],
      transactions: parsed.transactions ?? [],
      splits: parsed.splits ?? [],
      settlements: parsed.settlements ?? [],
      imports: parsed.imports ?? [],
      rules: parsed.rules ?? [],
    };
  } catch {
    return emptyDb();
  }
}

export function saveDb(db: LocalDb): void {
  localStorage.setItem(DB_KEY, JSON.stringify(db));
}

export function nextId(db: LocalDb): number {
  const id = db.nextId;
  db.nextId += 1;
  return id;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function todayIso(): string {
  return dateToIso(new Date());
}

export function dateToIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseIsoDate(value: string): Date {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function currentMonth(): string {
  return monthKey(new Date());
}

export function parseMonth(month: string): [number, number] {
  if (typeof month !== "string" || month.length !== 7 || month[4] !== "-") {
    throw new Error("Month must be in YYYY-MM format");
  }
  const [yearText, monthText] = month.split("-");
  if (!/^\d+$/.test(yearText) || !/^\d+$/.test(monthText)) {
    throw new Error("Month must be in YYYY-MM format");
  }
  const year = Number(yearText);
  const monthNumber = Number(monthText);
  if (year < 2000 || year > 2100 || monthNumber < 1 || monthNumber > 12) {
    throw new Error("Month is out of range");
  }
  return [year, monthNumber];
}

export function monthBounds(month: string): { start: string; nextStart: string; end: string } {
  const [year, monthNumber] = parseMonth(month);
  const startDate = new Date(year, monthNumber - 1, 1);
  const nextDate = new Date(year, monthNumber, 1);
  const endDate = new Date(year, monthNumber, 0);
  return {
    start: dateToIso(startDate),
    nextStart: dateToIso(nextDate),
    end: dateToIso(endDate),
  };
}

export function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = parseMonth(month);
  const index = year * 12 + (monthNumber - 1) + delta;
  const nextYear = Math.floor(index / 12);
  const nextMonth = (index % 12) + 1;
  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}`;
}

export function addDays(iso: string, days: number): string {
  const date = parseIsoDate(iso);
  date.setDate(date.getDate() + days);
  return dateToIso(date);
}

export function cleanDescription(value: string): string {
  return value.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

export function canonicalPerson(name: string): string {
  const cleaned = name.trim().replace(/\s+/g, " ");
  return cleaned
    .split(" ")
    .filter(Boolean)
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1).toLowerCase() : part))
    .join(" ");
}

export function titleCase(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const PASSWORD_ITERATIONS = 100_000;

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
    keyMaterial,
    256,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const digest = await pbkdf2(password, salt, PASSWORD_ITERATIONS);
  return `pbkdf2$${PASSWORD_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(digest)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    const [scheme, iterationsText, saltText, digestText] = stored.split("$");
    if (scheme !== "pbkdf2") return false;
    const actual = await pbkdf2(password, base64ToBytes(saltText), Number(iterationsText));
    const expected = base64ToBytes(digestText);
    if (actual.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < actual.length; i += 1) diff |= actual[i] ^ expected[i];
    return diff === 0;
  } catch {
    return false;
  }
}

export async function sha256Hex(value: string): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }
  // Extremely defensive fallback for non-secure contexts.
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0").repeat(8).slice(0, 64);
}
