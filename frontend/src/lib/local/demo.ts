import {
  categorize,
  normalizeText,
  seedUserDefaults,
  transactionTypeFor,
} from "./categorizer";
import {
  cleanDescription,
  currentMonth,
  dateToIso,
  nextId,
  nowIso,
  shiftMonth,
  type DbAccount,
  type DbCategory,
  type DbTransaction,
  type Direction,
  type LocalDb,
} from "./store";
import { sha256Hex } from "./store";

export const DEMO_EMAIL = "demo@paisa.app";
export const DEMO_PASSWORD = "demo1234";
export const DEMO_NAME = "Aarav Sharma";
const DEMO_PASSWORD_HASH =
  "pbkdf2$100000$cGFpc2EtZGVtby1zYWx0LTIwMjY=$9n0AQi3QiBqPLW3UBOK/FVTe5rqMPRRK6l0GmgBmnJ0=";

function makeRng(seedText: string): () => number {
  let seed = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    seed ^= seedText.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  return () => {
    seed += 0x6d2b79f5;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randRange(rng: () => number, start: number, stop: number, step = 1): number {
  const count = Math.floor((stop - start) / step);
  return start + Math.floor(rng() * (count + 1)) * step;
}

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

async function seedMonth(
  db: LocalDb,
  userId: number,
  account: DbAccount,
  categories: Map<string, DbCategory>,
  month: string,
  today: string,
): Promise<void> {
  const isCurrent = month === currentMonth();
  const todayDay = Number(today.slice(8, 10));
  const maxDay = isCurrent ? todayDay : 28;
  const rng = makeRng(`paisa-demo-${month}`);
  const counts = new Map<string, number>();
  const [yearText, monthText] = month.split("-");
  const year = Number(yearText);
  const monthNumber = Number(monthText);

  const dayOf = (day: number): string => {
    let target: number;
    if (isCurrent) {
      const scaled = Math.round((day * maxDay) / 28);
      target = Math.max(1, Math.min(maxDay, scaled));
    } else {
      target = Math.max(1, Math.min(day, maxDay));
    }
    return dateToIso(new Date(year, monthNumber - 1, target));
  };

  const add = async (
    day: number,
    description: string,
    amountRupees: number,
    direction: Direction = "debit",
    categoryName?: string,
    isExcluded?: boolean,
  ): Promise<DbTransaction> => {
    const txnDate = dayOf(day);
    const normalized = normalizeText(description).slice(0, 180);
    const base = `seed|acc${account.id}|${txnDate}|${direction}|${amountRupees * 100}|${normalized}`;
    const occurrence = counts.get(base) ?? 0;
    counts.set(base, occurrence + 1);
    const dedupeHash = await sha256Hex(`${base}|${occurrence}`);

    let category: DbCategory;
    let transactionType: DbTransaction["transaction_type"];
    let merchant: string;
    let excluded: boolean;

    if (categoryName !== undefined) {
      category = categories.get(categoryName) ?? Array.from(categories.values())[0];
      const typed = transactionTypeFor(category, direction);
      transactionType = typed.transactionType;
      merchant = categoryName;
      excluded = isExcluded ?? typed.isExcluded;
    } else {
      const suggestion = categorize(db, userId, description, direction, categories);
      category = suggestion.category;
      transactionType = suggestion.transaction_type;
      merchant = suggestion.merchant;
      excluded = isExcluded ?? suggestion.is_excluded;
    }

    const txn: DbTransaction = {
      id: nextId(db),
      user_id: userId,
      account_id: account.id,
      import_id: null,
      date: txnDate,
      description_raw: description,
      description_clean: cleanDescription(description),
      merchant,
      amount_paise: amountRupees * 100,
      direction,
      transaction_type: transactionType,
      category_id: category.id,
      is_excluded: excluded,
      is_manual: false,
      dedupe_hash: dedupeHash,
      created_at: nowIso(),
    };
    db.transactions.push(txn);
    return txn;
  };

  await add(1, "NEFT CR ACME TECHNOLOGIES SALARY", 125000, "credit");
  await add(3, "UPI/DR/RENT/RAHUL VERMA/RENT", 28000);
  await add(5, "UPI/DR/ZERODHA BROKING/MUTUAL FUND", 10000);
  await add(8, `UPI/DR/BESCOM ELECTRICITY BILL/${randInt(rng, 110000, 180000)}`, randRange(rng, 1240, 1890, 20));
  await add(10, "UPI/DR/JIO PLATFORMS/PAYMENT", 349);
  await add(12, "ACH D- NETFLIX ENTERTAINMENT", 649);
  await add(15, "UPI/DR/SPOTIFY INDIA/PAYMENT", 119);
  await add(18, "UPI/DR/CRED CLUB/CREDIT CARD", 14500);

  for (const day of [2, 7, 10, 16, 19, 23, 28]) {
    await add(
      day,
      `UPI/DR/${randInt(rng, 400000000000, 499999999999)}/ZEPTO MARKETPLACE/YESB/PAYMENT`,
      randRange(rng, 380, 1400, 20),
    );
  }
  for (const day of [4, 11, 20, 26]) {
    await add(
      day,
      `UPI/DR/${randInt(rng, 400000000000, 499999999999)}/ZOMATO LIMITED/HDFC/ORDER`,
      randRange(rng, 320, 940, 20),
    );
  }
  for (const day of [6, 21]) {
    await add(
      day,
      `UPI/DR/${randInt(rng, 400000000000, 499999999999)}/SWIGGY/ICIC/ORDER`,
      randRange(rng, 280, 720, 20),
    );
  }
  for (const day of [5, 22]) {
    await add(
      day,
      `UPI/DR/${randInt(rng, 400000000000, 499999999999)}/BLINKIT/ICIC/GROCERIES`,
      randRange(rng, 320, 920, 20),
    );
  }
  await add(12, "UPI/DR/BIGBASKET INNOVATIVE RETAIL/YESB", randRange(rng, 1280, 2280, 40));
  for (const day of [3, 9, 17, 24]) {
    await add(
      day,
      `UPI/DR/${randInt(rng, 400000000000, 499999999999)}/UBER INDIA/UTIB/RIDE`,
      randRange(rng, 110, 460, 10),
    );
  }
  await add(13, "UPI/DR/OLA MONEY/ICIC/RIDE", randRange(rng, 90, 260, 10));
  for (const day of [6, 20]) {
    await add(
      day,
      `UPI/DR/${randInt(rng, 400000000000, 499999999999)}/RAPIDO/YESB/RIDE`,
      randRange(rng, 50, 130, 10),
    );
  }
  for (const day of [2, 8, 15, 21]) {
    await add(day, "UPI/DR/THIRD WAVE COFFEE/HDFC/PAYMENT", randRange(rng, 180, 400, 10));
  }
  for (const day of [9, 19]) {
    await add(
      day,
      `UPI/DR/AMAZON PAY INDIA/YESB/${randInt(rng, 100000000000, 999999999999)}`,
      randRange(rng, 700, 3000, 100),
    );
  }
  await add(16, "UPI/DR/FLIPKART INTERNET/ICIC/ORDER", randRange(rng, 900, 2400, 100));
  await add(23, "UPI/DR/MYNTRA DESIGNS/HDFC/ORDER", randRange(rng, 1200, 2600, 100));
  await add(11, "UPI/DR/PHARMEASY/ICIC/ORDER", randRange(rng, 320, 760, 20));
  await add(13, "UPI/DR/BOOKMYSHOW/YESB/TICKETS", randRange(rng, 480, 880, 20));
  await add(17, "UPI/CR/ZOMATO REFUND/REFUND", randRange(rng, 180, 320, 5), "credit");

  if (isCurrent) {
    const trip = await add(8, "UPI/DR/MAKEMYTRIP INDIA/UTIB/BOOKING", 15000);
    db.splits.push({
      id: nextId(db),
      user_id: userId,
      transaction_id: trip.id,
      note: "Goa trip flights",
      total_paise: 15000 * 100,
      created_at: nowIso(),
      shares: [
        { id: nextId(db), member_name: "Priya", is_me: false, share_paise: 3750 * 100 },
        { id: nextId(db), member_name: "Neha", is_me: false, share_paise: 3750 * 100 },
        { id: nextId(db), member_name: "You", is_me: true, share_paise: 7500 * 100 },
      ],
    });
    const dinner = await add(14, "POS 46151234 ZOMATO LTD", 2200);
    db.splits.push({
      id: nextId(db),
      user_id: userId,
      transaction_id: dinner.id,
      note: "Sunday dinner at home",
      total_paise: 2200 * 100,
      created_at: nowIso(),
      shares: [
        { id: nextId(db), member_name: "Priya", is_me: false, share_paise: 550 * 100 },
        { id: nextId(db), member_name: "Rohan", is_me: false, share_paise: 550 * 100 },
        { id: nextId(db), member_name: "You", is_me: true, share_paise: 1100 * 100 },
      ],
    });
    db.settlements.push({
      id: nextId(db),
      user_id: userId,
      person_name: "Priya",
      amount_paise: 2000 * 100,
      date: dayOf(18),
      note: "UPI transfer",
      created_at: nowIso(),
    });
    db.settlements.push({
      id: nextId(db),
      user_id: userId,
      person_name: "Rohan",
      amount_paise: 550 * 100,
      date: dayOf(19),
      note: "Settled in full",
      created_at: nowIso(),
    });
  }
}

export async function seedDemo(db: LocalDb): Promise<void> {
  if (db.users.some((user) => user.email === DEMO_EMAIL)) return;
  const user = {
    id: nextId(db),
    name: DEMO_NAME,
    email: DEMO_EMAIL,
    password_hash: DEMO_PASSWORD_HASH,
    created_at: nowIso(),
  };
  db.users.push(user);
  const categories = seedUserDefaults(db, user.id);
  const account: DbAccount = {
    id: nextId(db),
    user_id: user.id,
    name: "HDFC Savings",
    bank_name: "HDFC Bank",
    account_last4: "4821",
    created_at: nowIso(),
  };
  db.accounts.push(account);
  const today = dateToIso(new Date());
  const current = currentMonth();
  for (const offset of [2, 1, 0]) {
    await seedMonth(db, user.id, account, categories, shiftMonth(current, -offset), today);
  }
}
