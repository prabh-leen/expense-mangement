import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { dateToIso, todayIso } from "./store";

export class StatementParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StatementParseError";
  }
}

export interface ParsedRow {
  date: string;
  description: string;
  amount_paise: number;
  direction: "debit" | "credit";
}

export interface ParseResult {
  rows: ParsedRow[];
  bank_name: string | null;
  parser: string;
}

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const SUPPORTED_EXTENSIONS = new Set(["csv", "xlsx", "pdf"]);

const CURRENCY_PREFIX_RE = /^\s*(?:₹|rs\.?|inr)\s*/i;
const AMOUNT_SUFFIX_RE = /\s*(?:₹|rs\.?|inr|dr\.?|cr\.?)\s*$/i;

function roundPaise(value: number): number {
  return Math.round((value + Number.EPSILON) * 100);
}

export function parseAmount(value: unknown): number | null {
  if (value === null || value === undefined || typeof value === "boolean") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return roundPaise(value);
  }
  let text = String(value).trim().replace(/\u00a0/g, " ").replace(/,/g, "");
  if (!text || ["-", "--", "N/A", "NA", "NIL"].includes(text)) return null;
  if (!/\d/.test(text)) return null;

  let negative = false;
  if (text.startsWith("(") && text.endsWith(")")) {
    negative = true;
    text = text.slice(1, -1).trim();
  }
  for (let i = 0; i < 2; i += 1) {
    text = text.replace(CURRENCY_PREFIX_RE, "");
    text = text.replace(AMOUNT_SUFFIX_RE, "");
  }
  if (text.startsWith("-")) {
    negative = true;
    text = text.slice(1).trim().replace(CURRENCY_PREFIX_RE, "");
  }
  if (text.endsWith("-")) {
    negative = true;
    text = text.slice(0, -1).trim();
  }
  const cleaned = text.replace(/[^0-9.]/g, "");
  if (cleaned === "" || cleaned === "." || (cleaned.match(/\./g)?.length ?? 0) > 1) return null;
  const numberValue = Number(cleaned);
  if (!Number.isFinite(numberValue)) return null;
  return roundPaise(negative ? -numberValue : numberValue);
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
  september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

function makeValidDate(year: number, month: number, day: number): string | null {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return dateToIso(date);
}

function expandYear(value: number): number {
  if (value >= 100) return value;
  return value < 50 ? 2000 + value : 1900 + value;
}

export function parseDateValue(value: unknown): string | null {
  if (value === null || value === undefined || typeof value === "boolean") return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const result = dateToIso(value);
    return result >= "1990-01-01" && result <= "2100-12-31" ? result : null;
  }
  if (typeof value === "number") {
    if (value < 20000 || value > 80000) return null;
    const utc = Date.UTC(1899, 11, 30) + Math.round(value) * 86_400_000;
    const date = new Date(utc);
    return dateToIso(new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  }
  const text = String(value).trim();
  if (!text || text.length > 40 || !/\d/.test(text)) return null;

  let match = text.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (match) {
    return makeValidDate(Number(match[1]), Number(match[2]), Number(match[3]));
  }

  match = text.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
  if (match) {
    return makeValidDate(expandYear(Number(match[3])), Number(match[2]), Number(match[1]));
  }

  match = text.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,9})[,\s-]+(\d{2,4})$/);
  if (match) {
    const month = MONTHS[match[2].toLowerCase()];
    if (month) return makeValidDate(expandYear(Number(match[3])), month, Number(match[1]));
  }

  match = text.match(/^([A-Za-z]{3,9})[\s-]+(\d{1,2})[,\s-]+(\d{2,4})$/);
  if (match) {
    const month = MONTHS[match[1].toLowerCase()];
    if (month) return makeValidDate(expandYear(Number(match[3])), month, Number(match[2]));
  }

  // If it only contains digits and separators with no clear date shape, reject.
  if (/^[\d.\s/-]+$/.test(text)) return null;
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return null;
  const iso = dateToIso(parsed);
  return iso >= "1990-01-01" && iso <= "2100-12-31" ? iso : null;
}

function cell(row: unknown[], index: number | null | undefined): unknown {
  if (index === null || index === undefined || index >= row.length) return null;
  return row[index];
}

function normHeader(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

const DATE_HEADERS = [
  "transactiondate", "txndate", "trandate", "dateoftransaction", "txnposteddate",
  "valuedate", "postingdate", "bookingdate", "date",
];
const DESC_HEADERS = [
  "narration", "description", "particulars", "transactionremarks", "transactiondetails",
  "transactiondescription", "remarks", "details", "narrative", "memo", "payee",
];
const DEBIT_HEADERS = [
  "debit", "withdrawal", "withdrawalamt", "withdrawalamount", "debitamount",
  "debitamt", "dramt", "paidout", "outflow", "amountdebited",
];
const CREDIT_HEADERS = [
  "credit", "deposit", "depositamt", "depositamount", "creditamount",
  "creditamt", "cramt", "paidin", "inflow", "amountcredited",
];
const AMOUNT_HEADERS = [
  "amount", "transactionamount", "txnamount", "amt", "amountinr", "amountrs",
];
const TYPE_HEADERS = [
  "drcr", "crdr", "debitcredit", "transactiontype", "txntype", "type", "indicator",
];
const IGNORE_DESC_RE = /opening balance|closing balance|brought forward|carried forward/i;

function pick(
  headers: string[],
  exact: string[],
  contains?: string[],
  exclude?: string[],
): number | null {
  for (const key of exact) {
    const index = headers.indexOf(key);
    if (index >= 0) return index;
  }
  if (contains) {
    for (let index = 0; index < headers.length; index += 1) {
      const header = headers[index];
      if (!header) continue;
      if (
        contains.some((token) => header.includes(token)) &&
        !(exclude ?? []).some((token) => header.includes(token))
      ) {
        return index;
      }
    }
  }
  return null;
}

interface HeaderMapping {
  date: number | null;
  description: number | null;
  debit: number | null;
  credit: number | null;
  amount: number | null;
  type: number | null;
}

function mapHeaders(headers: string[]): HeaderMapping {
  return {
    date: pick(headers, DATE_HEADERS, ["txndate", "transactiondate", "trandate", "valuedate", "postingdate"]),
    description: pick(headers, DESC_HEADERS, ["narration", "description", "particular", "remark", "detail", "narrative", "memo"]),
    debit: pick(headers, DEBIT_HEADERS, ["debit", "withdrawal"], ["balance", "count"]),
    credit: pick(headers, CREDIT_HEADERS, ["credit", "deposit"], ["balance", "count", "card"]),
    amount: pick(headers, AMOUNT_HEADERS, ["amount"], ["debit", "credit", "withdraw", "deposit", "balance", "closing"]),
    type: pick(headers, TYPE_HEADERS, ["drcr", "crdr", "debitcredit", "transactiontype", "txntype"]),
  };
}

function validMapping(mapping: HeaderMapping): boolean {
  const hasAmount = mapping.debit !== null || mapping.credit !== null || mapping.amount !== null;
  return mapping.date !== null && mapping.description !== null && hasAmount;
}

function findHeader(rows: unknown[][]): { index: number; mapping: HeaderMapping } | null {
  const limit = Math.min(rows.length, 60);
  for (let index = 0; index < limit; index += 1) {
    const row = rows[index];
    if (!row) continue;
    const headers = row.map((value) => normHeader(value));
    const mapping = mapHeaders(headers);
    if (validMapping(mapping)) return { index, mapping };
  }
  return null;
}

function looksCredit(text: string): boolean {
  return /CREDIT|REFUND|REVERSAL|SALARY|RECEIVED|DEPOSIT|CASHBACK|INTEREST/i.test(text);
}

function typeDirection(value: unknown): "credit" | "debit" | null {
  const text = normHeader(value);
  if (["c", "cr", "credit", "deposit", "in", "inflow", "received"].includes(text)) return "credit";
  if (["d", "dr", "debit", "withdrawal", "out", "outflow", "paid"].includes(text)) return "debit";
  if (text.includes("credit") && !text.includes("card")) return "credit";
  if (text.includes("debit") || text.includes("withdraw")) return "debit";
  return null;
}

export function parseGrid(rows: unknown[][]): ParsedRow[] {
  const header = findHeader(rows);
  if (!header) return [];
  const { index: headerIndex, mapping } = header;
  const parsed: ParsedRow[] = [];

  for (let rowIndex = headerIndex + 1; rowIndex < rows.length; rowIndex += 1) {
    const rawRow = rows[rowIndex];
    if (!rawRow) continue;
    const row = Array.from(rawRow);
    if (!row.some((value) => value !== null && value !== undefined && value !== "")) continue;

    const txnDate = parseDateValue(cell(row, mapping.date));
    if (!txnDate) continue;
    const rawDescription = cell(row, mapping.description);
    const description = String(rawDescription ?? "")
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!description || IGNORE_DESC_RE.test(description)) continue;

    let direction: "debit" | "credit" | null = null;
    let amount: number | null = null;
    const debitValue =
      mapping.debit !== null ? parseAmount(cell(row, mapping.debit)) : null;
    const creditValue =
      mapping.credit !== null ? parseAmount(cell(row, mapping.credit)) : null;

    if (debitValue !== null && debitValue !== 0) {
      amount = Math.abs(debitValue);
      direction = "debit";
    } else if (creditValue !== null && creditValue !== 0) {
      amount = Math.abs(creditValue);
      direction = "credit";
    } else {
      const rawAmount =
        mapping.amount !== null ? parseAmount(cell(row, mapping.amount)) : null;
      if (rawAmount === null || rawAmount === 0) continue;
      amount = Math.abs(rawAmount);
      if (rawAmount < 0) {
        direction = "debit";
      } else if (mapping.type !== null) {
        direction = typeDirection(cell(row, mapping.type)) ?? (looksCredit(description) ? "credit" : "debit");
      } else {
        direction = looksCredit(description) ? "credit" : "debit";
      }
    }

    if (amount === null || amount <= 0 || direction === null) continue;
    parsed.push({ date: txnDate, description, amount_paise: amount, direction });
  }
  return parsed;
}

function parseCsvRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char === "\r") {
      if (text[i + 1] !== "\n") {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      }
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function decodeText(data: Uint8Array): string {
  for (const encoding of ["utf-8", "windows-1252", "latin1"]) {
    try {
      return new TextDecoder(encoding, { fatal: encoding === "utf-8" }).decode(data);
    } catch {
      // Try the next encoding.
    }
  }
  return new TextDecoder().decode(data);
}

function parseCsv(data: Uint8Array): ParsedRow[] {
  const text = decodeText(data);
  if (!text.trim()) throw new StatementParseError("The CSV file is empty.");
  const sample = text.slice(0, 8192);
  const candidates = [",", ";", "\t", "|"];
  let delimiter = ",";
  let maxCount = -1;
  for (const candidate of candidates) {
    const count = sample.split(candidate).length - 1;
    if (count > maxCount) {
      maxCount = count;
      delimiter = candidate;
    }
  }
  if (maxCount <= 0) delimiter = ",";
  const rows = parseCsvRows(text, delimiter);
  const parsed = parseGrid(rows);
  if (parsed.length === 0) {
    throw new StatementParseError(
      "Could not find transaction rows. The CSV needs a header row with a date, " +
        "a description/narration, and an amount or debit/credit columns.",
    );
  }
  return parsed;
}

async function parseXlsx(data: Uint8Array): Promise<ParsedRow[]> {
  let XLSX: typeof import("xlsx");
  try {
    XLSX = await import("xlsx");
  } catch {
    throw new StatementParseError("Excel support could not be loaded.");
  }
  try {
    const workbook = XLSX.read(data, { type: "array", cellDates: true });
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) continue;
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        raw: true,
        defval: null,
      });
      const parsed = parseGrid(rows);
      if (parsed.length > 0) return parsed;
    }
  } catch {
    throw new StatementParseError("Could not open the Excel file. Is it a valid .xlsx file?");
  }
  throw new StatementParseError(
    "Could not find transaction rows in the workbook. Make sure the first sheet has " +
      "a header row with date, description and amount/debit/credit columns.",
  );
}

const DATE_PREFIX =
  "(?:\\d{1,2}[/-]\\d{1,2}[/-]\\d{2,4}" +
  "|\\d{1,2}[\\s-][A-Za-z]{3,9}[,\\s-]+\\d{2,4}" +
  "|\\d{4}-\\d{2}-\\d{2})";
const LINE_START_RE = new RegExp(`^\\s*(${DATE_PREFIX})\\s+(.+)$`);
const PDF_AMOUNT_RE =
  /(?<![\w.])(?:₹|Rs\.?|INR)?\s?(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})|\d+\.\d{2})(?![\w])/g;
const DRCR_END_RE = /\s+(DR|CR|DR\.|CR\.)\s*$/i;
const DRCR_ANY_RE = /(?<![A-Za-z])(DR|CR)\.?(?![A-Za-z])/gi;

export function detectBank(text: string): string | null {
  const upper = text.toUpperCase();
  const banks: Array<[string, string]> = [
    ["HDFC", "HDFC Bank"],
    ["ICICI", "ICICI Bank"],
    ["STATE BANK OF INDIA", "State Bank of India"],
    ["SBI", "State Bank of India"],
    ["AXIS BANK", "Axis Bank"],
    ["KOTAK", "Kotak Mahindra Bank"],
    ["YES BANK", "Yes Bank"],
    ["IDFC", "IDFC FIRST Bank"],
    ["PUNJAB NATIONAL BANK", "Punjab National Bank"],
    ["BANK OF BARODA", "Bank of Baroda"],
  ];
  for (const [needle, name] of banks) {
    if (new RegExp(`\\b${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(upper)) {
      return name;
    }
  }
  return null;
}

export function parsePdfTextLines(text: string): ParsedRow[] {
  const parsed: ParsedRow[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
    if (!line) continue;
    const match = line.match(LINE_START_RE);
    if (!match) continue;
    const txnDate = parseDateValue(match[1]);
    const rest = match[2].trim();
    if (!txnDate || !rest) continue;

    const amountMatches = Array.from(rest.matchAll(PDF_AMOUNT_RE));
    if (amountMatches.length === 0) continue;
    let chosen = amountMatches[amountMatches.length - 1];
    if (amountMatches.length >= 2) {
      let candidate = amountMatches[amountMatches.length - 2];
      const candidateValue = Number(candidate[1].replace(/,/g, ""));
      if (candidateValue === 0 && amountMatches.length >= 3) {
        candidate = amountMatches[amountMatches.length - 3];
      }
      chosen = candidate;
    }
    const amount = parseAmount(chosen[1]);
    if (amount === null || amount <= 0) continue;

    const chosenIndex = chosen.index ?? 0;
    const cut =
      amountMatches.length >= 2
        ? Math.min(chosenIndex, amountMatches[amountMatches.length - 2].index ?? chosenIndex)
        : chosenIndex;
    let description = rest.slice(0, cut).replace(/^[\s\-|]+|[\s\-|]+$/g, "");
    description = description.replace(DRCR_ANY_RE, " ").replace(/\s+/g, " ").replace(/^[\s\-|]+|[\s\-|]+$/g, "");
    if (!description) continue;

    const drcrAtEnd = rest.match(DRCR_END_RE);
    const markerSlice = rest.slice(Math.max(0, chosenIndex - 5), chosenIndex + chosen[0].length + 5);
    const marker = markerSlice.match(DRCR_ANY_RE);
    let direction: "debit" | "credit";
    if (drcrAtEnd) {
      direction = drcrAtEnd[1].toUpperCase().startsWith("C") ? "credit" : "debit";
    } else if (marker) {
      direction = marker[0].toUpperCase().startsWith("CR") ? "credit" : "debit";
    } else {
      direction = looksCredit(description) ? "credit" : "debit";
    }
    parsed.push({ date: txnDate, description, amount_paise: amount, direction });
  }
  return parsed;
}

interface PdfTextItem {
  str?: string;
  transform?: number[];
}

function linesFromPdfItems(items: unknown[]): string {
  const parts: Array<{ text: string; x: number; y: number }> = [];
  for (const item of items) {
    const textItem = item as PdfTextItem;
    if (typeof textItem.str !== "string" || !textItem.str.trim()) continue;
    const transform = textItem.transform ?? [1, 0, 0, 1, 0, 0];
    parts.push({ text: textItem.str, x: transform[4] ?? 0, y: transform[5] ?? 0 });
  }
  parts.sort((a, b) => (Math.abs(b.y - a.y) > 3 ? b.y - a.y : a.x - b.x));
  const lines: string[] = [];
  let currentY: number | null = null;
  let current: typeof parts = [];
  const flush = () => {
    if (current.length === 0) return;
    current.sort((a, b) => a.x - b.x);
    const text = current
      .map((part) => part.text)
      .join(" ")
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (text) lines.push(text);
    current = [];
  };
  for (const part of parts) {
    if (currentY !== null && Math.abs(part.y - currentY) > 3) {
      flush();
    }
    currentY = part.y;
    current.push(part);
  }
  flush();
  return lines.join("\n");
}

async function parsePdf(
  data: Uint8Array,
  filename: string,
  password: string | null,
): Promise<ParseResult> {
  let pdfjs: typeof import("pdfjs-dist");
  try {
    pdfjs = await import("pdfjs-dist");
  } catch {
    throw new StatementParseError("PDF support could not be loaded.");
  }
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

  let pdf;
  let loadingTask;
  try {
    loadingTask = pdfjs.getDocument({
      data: new Uint8Array(data),
      password: password ?? undefined,
    });
    pdf = await loadingTask.promise;
  } catch (error) {
    const message = String((error as Error)?.message ?? error).toLowerCase();
    if (message.includes("password") || message.includes("decrypt") || message.includes("encrypted")) {
      throw new StatementParseError(
        "This PDF is password protected. Enter the statement password and try again.",
      );
    }
    throw new StatementParseError("Could not open the PDF. Is the file valid and not corrupted?");
  }

  try {
    const textParts: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      textParts.push(linesFromPdfItems(content.items as unknown[]));
    }
    const fullText = textParts.join("\n");
    const stem = filename.replace(/\.[^.]+$/, "").replace(/_/g, " ");
    const bank = detectBank(fullText) ?? detectBank(stem);
    const rows = parsePdfTextLines(fullText);
    if (rows.length > 0) {
      return { rows, bank_name: bank, parser: "pdf-text" };
    }
  } finally {
    void loadingTask?.destroy();
  }

  throw new StatementParseError(
    "Could not extract transactions from this PDF. Scanned/image PDFs need OCR (not supported yet). " +
      "Try exporting a CSV or Excel statement from your bank instead.",
  );
}

export function fileExtension(filename: string): string {
  const index = filename.lastIndexOf(".");
  if (index < 0) return "";
  return filename.slice(index + 1).toLowerCase();
}

export async function parseStatement(
  buffer: ArrayBuffer,
  filename: string,
  password?: string | null,
): Promise<ParseResult> {
  const data = new Uint8Array(buffer);
  if (data.byteLength === 0) throw new StatementParseError("The uploaded file is empty.");
  if (data.byteLength > MAX_UPLOAD_BYTES) {
    throw new StatementParseError("The file is larger than the 10 MB upload limit.");
  }
  const extension = fileExtension(filename);
  if (!SUPPORTED_EXTENSIONS.has(extension)) {
    throw new StatementParseError("Unsupported file type. Upload a CSV, XLSX or PDF bank statement.");
  }

  let rows: ParsedRow[];
  let bank: string | null = null;
  let parser: string;
  if (extension === "csv") {
    rows = parseCsv(data);
    parser = "csv";
  } else if (extension === "xlsx") {
    rows = await parseXlsx(data);
    parser = "xlsx";
  } else {
    const result = await parsePdf(data, filename, password ?? null);
    rows = result.rows;
    bank = result.bank_name;
    parser = result.parser;
  }
  if (rows.length === 0) throw new StatementParseError("No transactions were found in this statement.");
  return { rows, bank_name: bank, parser };
}

function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function buildSampleStatementCsv(): string {
  const today = todayIso();
  const [year, month, day] = today.split("-").map(Number);
  const dayOf = (value: number) => {
    const date = new Date(year, month - 1, Math.min(value, day));
    return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;
  };
  const rows: Array<[string, string, string, string, string]> = [
    [dayOf(1), "NEFT CR ACME TECHNOLOGIES SALARY", "", "1,25,000.00", "1,42,000.00"],
    [dayOf(2), "UPI/DR/408812345671/RENT/RAHUL VERMA/RENT", "28,000.00", "", "1,14,000.00"],
    [dayOf(3), "UPI/DR/408812345672/ZEPTO MARKETPLACE/YESB/PAYMENT", "1,248.00", "", "1,12,752.00"],
    [dayOf(4), "UPI/DR/408812345673/SWIGGY/ICIC/ORDER", "486.00", "", "1,12,266.00"],
    [dayOf(5), "POS 46151234 ZOMATO LTD", "742.00", "", "1,11,524.00"],
    [dayOf(6), "UPI/DR/408812345675/UBER INDIA/UTIB/RIDE", "318.00", "", "1,11,206.00"],
    [dayOf(7), "UPI/DR/408812345676/THIRD WAVE COFFEE/HDFC", "420.00", "", "1,10,786.00"],
    [dayOf(8), "UPI/DR/408812345677/AMAZON PAY INDIA/YESB", "2,499.00", "", "1,08,287.00"],
    [dayOf(9), "ACH D- NETFLIX ENTERTAINMENT", "649.00", "", "1,07,638.00"],
    [dayOf(10), "UPI/DR/408812345679/JIO PLATFORMS/PAYMENT", "349.00", "", "1,07,289.00"],
    [dayOf(11), "UPI/DR/408812345680/BESCOM ELECTRICITY BILL", "1,640.00", "", "1,05,649.00"],
    [dayOf(12), "UPI/DR/408812345681/CRED CLUB/CREDIT CARD", "9,500.00", "", "96,149.00"],
    [dayOf(13), "UPI/DR/408812345682/BLINKIT/ICIC/GROCERIES", "864.00", "", "95,285.00"],
    [dayOf(14), "UPI/DR/408812345683/VIKRAM STORE/CNRB/PURCHASE", "530.00", "", "94,755.00"],
    [dayOf(15), "UPI/DR/408812345684/ZERODHA BROKING/MUTUAL FUND", "10,000.00", "", "84,755.00"],
    [dayOf(16), "UPI/CR/408812349001/ZOMATO REFUND/REFUND", "", "245.00", "85,000.00"],
  ];
  const lines = [
    ["HDFC Bank Limited - Savings Account Statement"],
    ["Account Number: XXXXXX4821"],
    [],
    ["Txn Date", "Narration", "Withdrawal Amt.", "Deposit Amt.", "Closing Balance"],
    ...rows,
  ];
  return lines.map((row) => row.map((value) => csvEscape(value)).join(",")).join("\r\n") + "\r\n";
}
