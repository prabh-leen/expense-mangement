import type { DbCategory, DbRule, Direction, LocalDb, TransactionType } from "./store";
import { cleanDescription, nextId, nowIso, titleCase } from "./store";

export const CATEGORY_SEEDS: Array<[string, "expense" | "income" | "transfer", string]> = [
  ["Food & Dining", "expense", "#F97316"],
  ["Groceries", "expense", "#22A06B"],
  ["Transport", "expense", "#3B82F6"],
  ["Shopping", "expense", "#8B5CF6"],
  ["Bills & Utilities", "expense", "#EAB308"],
  ["Rent", "expense", "#6366F1"],
  ["Health", "expense", "#EC4899"],
  ["Entertainment", "expense", "#F43F5E"],
  ["Travel", "expense", "#14B8A6"],
  ["Education", "expense", "#0EA5E9"],
  ["Investments", "expense", "#0D9488"],
  ["Other", "expense", "#64748B"],
  ["Uncategorized", "expense", "#94A3B8"],
  ["Income", "income", "#16A34A"],
  ["Transfers", "transfer", "#94A3B8"],
];

interface MerchantRule {
  pattern: string;
  merchant: string;
  category: string;
}

const MERCHANT_RULES: MerchantRule[] = [
  { pattern: "INSTAMART", merchant: "Swiggy Instamart", category: "Groceries" },
  { pattern: "ZEPTO", merchant: "Zepto", category: "Groceries" },
  { pattern: "BLINKIT", merchant: "Blinkit", category: "Groceries" },
  { pattern: "BIGBASKET|BIG BASKET", merchant: "BigBasket", category: "Groceries" },
  { pattern: "\\bDMART\\b|\\bD-MART\\b", merchant: "DMart", category: "Groceries" },
  { pattern: "RELIANCE FRESH|RELIANCE SMART", merchant: "Reliance Fresh", category: "Groceries" },
  { pattern: "MORE RETAIL|MORE MEGASTORE", merchant: "More Supermarket", category: "Groceries" },
  { pattern: "ZOMATO", merchant: "Zomato", category: "Food & Dining" },
  { pattern: "\\bSWIGGY\\b", merchant: "Swiggy", category: "Food & Dining" },
  { pattern: "DOMINO", merchant: "Domino's", category: "Food & Dining" },
  { pattern: "PIZZA HUT", merchant: "Pizza Hut", category: "Food & Dining" },
  { pattern: "MCDONALD", merchant: "McDonald's", category: "Food & Dining" },
  { pattern: "\\bKFC\\b", merchant: "KFC", category: "Food & Dining" },
  { pattern: "STARBUCKS", merchant: "Starbucks", category: "Food & Dining" },
  { pattern: "THIRD WAVE|BLUE TOKAI|CHAI POINT|CHAAYOS|COFFEE", merchant: "Coffee Shop", category: "Food & Dining" },
  { pattern: "TRUFFLES", merchant: "Truffles", category: "Food & Dining" },
  { pattern: "\\bTOIT\\b", merchant: "Toit", category: "Food & Dining" },
  { pattern: "BYG BREWERY|SOCIAL", merchant: "SOCIAL", category: "Food & Dining" },
  { pattern: "FAASOS|BEHRUZ|EATSURE|FRESH MENU", merchant: "Cloud Kitchen", category: "Food & Dining" },
  { pattern: "UBER", merchant: "Uber", category: "Transport" },
  { pattern: "\\bOLA\\b", merchant: "Ola", category: "Transport" },
  { pattern: "RAPIDO", merchant: "Rapido", category: "Transport" },
  { pattern: "NAMMA YATRI", merchant: "Namma Yatri", category: "Transport" },
  { pattern: "\\bBMTC\\b|\\bDMRC\\b|\\bMETRO\\b", merchant: "Metro Rail", category: "Transport" },
  { pattern: "INDIAN OIL|IOCL|BHARAT PETROLEUM|BPCL|HP PETROL|HPCL|\\bSHELL\\b", merchant: "Fuel Station", category: "Transport" },
  { pattern: "FASTAG", merchant: "FASTag", category: "Transport" },
  { pattern: "\\bIRCTC\\b", merchant: "IRCTC", category: "Travel" },
  { pattern: "MAKEMYTRIP", merchant: "MakeMyTrip", category: "Travel" },
  { pattern: "REDBUS", merchant: "RedBus", category: "Travel" },
  { pattern: "GOIBIBO", merchant: "Goibibo", category: "Travel" },
  { pattern: "AMAZON", merchant: "Amazon", category: "Shopping" },
  { pattern: "FLIPKART", merchant: "Flipkart", category: "Shopping" },
  { pattern: "MYNTRA", merchant: "Myntra", category: "Shopping" },
  { pattern: "\\bAJIO\\b", merchant: "AJIO", category: "Shopping" },
  { pattern: "NYKAA", merchant: "Nykaa", category: "Shopping" },
  { pattern: "TATACLIQ|TATA CLIQ", merchant: "Tata CLiQ", category: "Shopping" },
  { pattern: "\\bIKEA\\b", merchant: "IKEA", category: "Shopping" },
  { pattern: "CROMA|RELIANCE DIGITAL", merchant: "Croma", category: "Shopping" },
  { pattern: "NETFLIX", merchant: "Netflix", category: "Entertainment" },
  { pattern: "SPOTIFY", merchant: "Spotify", category: "Entertainment" },
  { pattern: "HOTSTAR", merchant: "JioHotstar", category: "Entertainment" },
  { pattern: "BOOKMYSHOW", merchant: "BookMyShow", category: "Entertainment" },
  { pattern: "\\bPVR\\b|\\bINOX\\b", merchant: "PVR INOX", category: "Entertainment" },
  { pattern: "\\bJIO\\b", merchant: "Jio", category: "Bills & Utilities" },
  { pattern: "AIRTEL", merchant: "Airtel", category: "Bills & Utilities" },
  { pattern: "VODAFONE|\\bVI POSTPAID\\b", merchant: "Vi", category: "Bills & Utilities" },
  { pattern: "\\bBSNL\\b", merchant: "BSNL", category: "Bills & Utilities" },
  { pattern: "BESCOM|MSEB|ADANI ELECTRICITY|TATA POWER|ELECTRICITY|ELECTRIC BILL", merchant: "Electricity", category: "Bills & Utilities" },
  { pattern: "INDANE|HP GAS|GAS BILL|\\bGAIL\\b", merchant: "Gas Bill", category: "Bills & Utilities" },
  { pattern: "BWSSB|WATER BILL", merchant: "Water Bill", category: "Bills & Utilities" },
  { pattern: "ACT FIBERNET|HATHWAY|BROADBAND", merchant: "Broadband", category: "Bills & Utilities" },
  { pattern: "LIC OF INDIA|INSURANCE|ACKO|POLICYBAZAAR", merchant: "Insurance", category: "Bills & Utilities" },
  { pattern: "\\bRENT\\b|HOUSE RENT", merchant: "Rent", category: "Rent" },
  { pattern: "ZERODHA|GROWW|UPSTOX|MUTUAL FUND|\\bSIP\\b|ANGEL ONE", merchant: "Investments", category: "Investments" },
  { pattern: "PHARMEASY|APOLLO PHARMACY|NETMEDS|TATA 1MG|\\b1MG\\b|MEDPLUS", merchant: "Pharmacy", category: "Health" },
  { pattern: "APOLLO", merchant: "Apollo Hospitals", category: "Health" },
  { pattern: "CULT\\.?FIT|\\bCULT\\b|GYM|FITNESS", merchant: "Gym & Fitness", category: "Health" },
  { pattern: "UDEMY|COURSERA|BYJU|UNACADEMY|SCHOOL FEE|COLLEGE FEE|TUITION", merchant: "Education", category: "Education" },
  { pattern: "SALARY", merchant: "Salary", category: "Income" },
];

const COMPILED_RULES = MERCHANT_RULES.map((rule) => ({ rule, regex: new RegExp(rule.pattern, "i") }));

const TRANSFER_RE =
  /CREDIT CARD PAYMENT|CC PAYMENT|CRED CLUB|CRED PAYMENT|CREDIT CARD BILL|SELF TRANSFER|TRANSFER TO SELF|TRANSFER TO SAVINGS|NEFT TO SELF|UPI TO SELF/i;
const REFUND_RE = /REFUND|REVERSAL|CHARGEBACK|CASHBACK/i;
const SALARY_RE = /SALARY|SAL CR|PAYROLL/i;

const UPI_STOPWORDS = new Set([
  "UPI", "DR", "CR", "NEFT", "IMPS", "RTGS", "POS", "ATM", "TXN", "PAYMENT",
  "PAYMENTS", "P2M", "P2A", "BANK", "YESB", "HDFC", "ICIC", "SBIN", "UTIB",
  "KKBK", "AXIS", "BARB", "PUNB", "CNRB", "IDIB", "INB", "REF", "NO", "BY",
  "TO", "FROM", "THE", "LTD", "PVT", "LIMITED", "PRIVATE", "INDIA", "ONLINE",
  "MOBILE", "INTERNET", "TRANSFER", "SENT", "RECEIVED", "COLLECT", "REQUEST",
]);

export function seedUserDefaults(db: LocalDb, userId: number): Map<string, DbCategory> {
  const existing = new Map<string, DbCategory>();
  for (const category of db.categories) {
    if (category.user_id === userId) existing.set(category.name, category);
  }
  if (existing.size > 0) return existing;

  CATEGORY_SEEDS.forEach(([name, kind, color], index) => {
    const category: DbCategory = {
      id: nextId(db),
      user_id: userId,
      name,
      kind,
      color,
      sort_order: index,
    };
    db.categories.push(category);
    existing.set(name, category);
  });
  return existing;
}

export function categoriesByName(db: LocalDb, userId: number): Map<string, DbCategory> {
  const categories = new Map<string, DbCategory>();
  for (const category of db.categories) {
    if (category.user_id === userId) categories.set(category.name, category);
  }
  return categories;
}

export function normalizeText(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function deriveMerchant(description: string): string {
  const cleaned = cleanDescription(description);
  if (!cleaned) return "Unknown";
  const parts = cleaned
    .split(/[\/|\\\-]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  for (const part of parts) {
    const words = part.split(/[\s_]+/).filter(Boolean);
    const alphaWords = words.filter(
      (word) => /^[A-Za-z]+$/.test(word) && word.length > 2 && !UPI_STOPWORDS.has(word.toUpperCase()),
    );
    if (alphaWords.length > 0) {
      return titleCase(alphaWords.join(" ")).slice(0, 40);
    }
  }
  const alpha = cleaned.replace(/[^A-Za-z ]+/g, " ").replace(/\s+/g, " ").trim();
  if (alpha) return titleCase(alpha).slice(0, 40);
  return cleaned.slice(0, 40);
}

function matchBuiltin(text: string): MerchantRule | null {
  for (const { rule, regex } of COMPILED_RULES) {
    if (regex.test(text)) return rule;
  }
  return null;
}

function matchCustom(
  db: LocalDb,
  userId: number,
  categories: Map<string, DbCategory>,
  description: string,
): { rule: DbRule; category: DbCategory } | null {
  const normalized = normalizeText(description);
  const rules = db.rules
    .filter((rule) => rule.user_id === userId)
    .sort((a, b) => b.id - a.id);
  for (const rule of rules) {
    if (rule.pattern && normalized.includes(rule.pattern)) {
      const category = db.categories.find((item) => item.id === rule.category_id && item.user_id === userId);
      if (category) return { rule, category };
    }
  }
  return null;
}

export function transactionTypeFor(
  category: DbCategory,
  direction: Direction,
): { transactionType: TransactionType; isExcluded: boolean } {
  if (category.kind === "income") return { transactionType: "income", isExcluded: false };
  if (category.kind === "transfer") return { transactionType: "transfer", isExcluded: true };
  if (direction === "credit") return { transactionType: "refund", isExcluded: false };
  return { transactionType: "expense", isExcluded: false };
}

export interface CategorizeSuggestion {
  merchant: string;
  category: DbCategory;
  transaction_type: TransactionType;
  is_excluded: boolean;
  matched_by: string;
}

export function categorize(
  db: LocalDb,
  userId: number,
  description: string,
  direction: Direction,
  categories?: Map<string, DbCategory>,
): CategorizeSuggestion {
  const cats = categories ?? categoriesByName(db, userId);
  const cleaned = cleanDescription(description);
  const upper = cleaned.toUpperCase();

  const fallbackCategory = (name: string): DbCategory => {
    return (
      cats.get(name) ??
      cats.get("Other") ??
      Array.from(cats.values())[0] ?? {
        id: 0,
        user_id: userId,
        name: "Other",
        kind: "expense",
        color: "#64748B",
        sort_order: 0,
      }
    );
  };

  const custom = matchCustom(db, userId, cats, cleaned);
  if (custom) {
    const typed = transactionTypeFor(custom.category, direction);
    return {
      merchant: custom.rule.merchant,
      category: custom.category,
      transaction_type: typed.transactionType,
      is_excluded: typed.isExcluded,
      matched_by: "custom_rule",
    };
  }

  const builtin = matchBuiltin(upper);

  if (direction === "debit" && TRANSFER_RE.test(upper)) {
    return {
      merchant: "Credit Card / Self Transfer",
      category: fallbackCategory("Transfers"),
      transaction_type: "transfer",
      is_excluded: true,
      matched_by: "transfer_rule",
    };
  }

  if (direction === "credit") {
    if (SALARY_RE.test(upper)) {
      return {
        merchant: "Salary",
        category: fallbackCategory("Income"),
        transaction_type: "income",
        is_excluded: false,
        matched_by: "salary_rule",
      };
    }
    if (builtin && builtin.category !== "Income") {
      const category = fallbackCategory(builtin.category);
      if (category.kind === "expense") {
        return {
          merchant: builtin.merchant,
          category,
          transaction_type: "refund",
          is_excluded: false,
          matched_by: "merchant_refund_rule",
        };
      }
      const typed = transactionTypeFor(category, direction);
      return {
        merchant: builtin.merchant,
        category,
        transaction_type: typed.transactionType,
        is_excluded: typed.isExcluded,
        matched_by: "merchant_rule",
      };
    }
    const merchant = REFUND_RE.test(upper) ? "Refund" : deriveMerchant(cleaned);
    return {
      merchant,
      category: fallbackCategory("Income"),
      transaction_type: "income",
      is_excluded: false,
      matched_by: "credit_default",
    };
  }

  if (builtin && builtin.category !== "Income") {
    const category = fallbackCategory(builtin.category);
    const typed = transactionTypeFor(category, direction);
    return {
      merchant: builtin.merchant,
      category,
      transaction_type: typed.transactionType,
      is_excluded: typed.isExcluded,
      matched_by: "merchant_rule",
    };
  }

  return {
    merchant: deriveMerchant(cleaned),
    category: fallbackCategory("Uncategorized"),
    transaction_type: "expense",
    is_excluded: false,
    matched_by: "unmatched",
  };
}

export function makeRulePattern(merchant: string, description: string): string {
  const normalizedMerchant = normalizeText(merchant);
  if (normalizedMerchant.length >= 3 && normalizedMerchant.length <= 60) {
    return normalizedMerchant;
  }
  return normalizeText(description).split(" ").slice(0, 6).join(" ");
}

export function rememberRule(
  db: LocalDb,
  userId: number,
  description: string,
  merchant: string,
  category: DbCategory,
): void {
  const pattern = makeRulePattern(merchant, description);
  if (!pattern) return;
  const existing = db.rules.find((rule) => rule.user_id === userId && rule.pattern === pattern);
  if (existing) {
    existing.merchant = merchant;
    existing.category_id = category.id;
    return;
  }
  db.rules.push({
    id: nextId(db),
    user_id: userId,
    pattern,
    merchant,
    category_id: category.id,
    created_at: nowIso(),
  });
}
