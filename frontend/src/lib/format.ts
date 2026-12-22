const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
});

const inrDecimalFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
  minimumFractionDigits: 2,
});

/** Format integer paise as Indian rupees, e.g. ₹1,25,000 or ₹450.50. */
export function formatINR(paise: number, options?: { decimals?: boolean; signed?: boolean }): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  const hasPaise = Math.abs(safe) % 100 !== 0;
  const abs = Math.abs(safe);
  const formatted = options?.decimals || hasPaise
    ? inrDecimalFormatter.format(abs / 100)
    : inrFormatter.format(abs / 100);
  const sign = safe < 0 ? "−" : options?.signed && safe > 0 ? "+" : "";
  return `${sign}${formatted}`;
}

/** Compact axis-friendly currency label: ₹850, ₹1.2k, ₹1.5L. */
export function formatCompactINR(paise: number): string {
  const rupees = Math.round(paise / 100);
  const abs = Math.abs(rupees);
  if (abs >= 1_00_00_000) return `₹${(rupees / 1_00_00_000).toFixed(1)}Cr`;
  if (abs >= 1_00_000) return `₹${(rupees / 1_00_000).toFixed(1)}L`;
  if (abs >= 1_000) {
    const thousands = rupees / 1_000;
    return `₹${Number.isInteger(thousands) ? thousands : thousands.toFixed(1)}k`;
  }
  return `₹${rupees}`;
}

/** Parse a rupee amount typed by a user into integer paise. Returns null if invalid. */
export function rupeesToPaise(value: string | number): number | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return null;
    return Math.round(value * 100);
  }
  const cleaned = value.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 100);
}

export function paiseToInput(paise: number): string {
  const rupees = paise / 100;
  return Number.isInteger(rupees) ? String(rupees) : rupees.toFixed(2);
}

function parseISODate(iso: string): Date {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
}

export function todayISO(): string {
  return toISODate(new Date());
}

export function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/** "2026-12" -> "December 2026" */
export function monthLabel(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  if (!year || !monthNumber) return month;
  return new Date(year, monthNumber - 1, 1).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });
}

export function monthLabelShort(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  if (!year || !monthNumber) return month;
  return new Date(year, monthNumber - 1, 1).toLocaleDateString("en-IN", {
    month: "short",
    year: "numeric",
  });
}

/** "2026-12-22" -> "22 Dec" */
export function formatDayShort(iso: string): string {
  return parseISODate(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

/** "2026-12-22" -> "22 Dec 2026" */
export function formatDate(iso: string): string {
  return parseISODate(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** "2026-12-22" -> "Mon, 22 Dec" */
export function formatDayLong(iso: string): string {
  return parseISODate(iso).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

function relativeDayLabel(iso: string): string | null {
  const today = todayISO();
  if (iso === today) return "Today";
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (iso === toISODate(yesterday)) return "Yesterday";
  return null;
}

/** "Today", "Yesterday" or "Mon, 22 Dec" */
export function dateGroupLabel(iso: string): string {
  return relativeDayLabel(iso) ?? formatDayLong(iso);
}

export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const AVATAR_PALETTE = [
  { bg: "#E4F1EB", fg: "#1B5A40" },
  { bg: "#FDE9E3", fg: "#C24B30" },
  { bg: "#ECE7FB", fg: "#6247AA" },
  { bg: "#FFF1D6", fg: "#96620F" },
  { bg: "#E3F0FC", fg: "#2563A6" },
  { bg: "#FBE5F0", fg: "#A63B72" },
];

export function avatarColors(name: string): { bg: string; fg: string } {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

/** Add alpha to a #RRGGBB hex colour. */
export function withAlpha(hex: string, alpha: number): string {
  const normalized = hex.replace("#", "");
  if (normalized.length !== 6) return hex;
  const r = parseInt(normalized.slice(0, 2), 16);
  const g = parseInt(normalized.slice(2, 4), 16);
  const b = parseInt(normalized.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : plural ?? `${singular}s`}`;
}

export const TRANSACTION_TYPE_LABELS: Record<string, string> = {
  expense: "Expense",
  income: "Income",
  transfer: "Transfer",
  refund: "Refund",
};

/** Your share when a bill is split equally; you absorb any paise rounding remainder. */
export function yourEqualShare(totalPaise: number, friendCount: number): number {
  const peopleCount = friendCount + 1;
  if (peopleCount <= 1) return totalPaise;
  const base = Math.floor(totalPaise / peopleCount);
  const remainder = totalPaise - base * peopleCount;
  return base + remainder;
}
