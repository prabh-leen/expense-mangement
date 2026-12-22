"""Merchant recognition and categorisation rules.

The engine is deliberately rules-first: it is fast, explainable, works offline and
never sends bank statement contents to a third party. User corrections can be
saved as personal rules which take priority over the built-in set.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Category, UserRule

CATEGORY_SEEDS: list[tuple[str, str, str]] = [
    # name, kind, colour
    ("Food & Dining", "expense", "#F97316"),
    ("Groceries", "expense", "#22A06B"),
    ("Transport", "expense", "#3B82F6"),
    ("Shopping", "expense", "#8B5CF6"),
    ("Bills & Utilities", "expense", "#EAB308"),
    ("Rent", "expense", "#6366F1"),
    ("Health", "expense", "#EC4899"),
    ("Entertainment", "expense", "#F43F5E"),
    ("Travel", "expense", "#14B8A6"),
    ("Education", "expense", "#0EA5E9"),
    ("Investments", "expense", "#0D9488"),
    ("Other", "expense", "#64748B"),
    ("Uncategorized", "expense", "#94A3B8"),
    ("Income", "income", "#16A34A"),
    ("Transfers", "transfer", "#94A3B8"),
]


@dataclass(frozen=True)
class MerchantRule:
    pattern: str
    merchant: str
    category: str

    def regex(self) -> re.Pattern[str]:
        return re.compile(self.pattern, re.IGNORECASE)


# Order matters: the first matching rule wins, so put specific patterns first.
MERCHANT_RULES: list[MerchantRule] = [
    MerchantRule(r"INSTAMART", "Swiggy Instamart", "Groceries"),
    MerchantRule(r"ZEPTO", "Zepto", "Groceries"),
    MerchantRule(r"BLINKIT", "Blinkit", "Groceries"),
    MerchantRule(r"BIGBASKET|BIG BASKET", "BigBasket", "Groceries"),
    MerchantRule(r"\bDMART\b|\bD-MART\b", "DMart", "Groceries"),
    MerchantRule(r"RELIANCE FRESH|RELIANCE SMART", "Reliance Fresh", "Groceries"),
    MerchantRule(r"MORE RETAIL|MORE MEGASTORE", "More Supermarket", "Groceries"),
    MerchantRule(r"ZOMATO", "Zomato", "Food & Dining"),
    MerchantRule(r"\bSWIGGY\b", "Swiggy", "Food & Dining"),
    MerchantRule(r"DOMINO", "Domino's", "Food & Dining"),
    MerchantRule(r"PIZZA HUT", "Pizza Hut", "Food & Dining"),
    MerchantRule(r"MCDONALD", "McDonald's", "Food & Dining"),
    MerchantRule(r"\bKFC\b", "KFC", "Food & Dining"),
    MerchantRule(r"STARBUCKS", "Starbucks", "Food & Dining"),
    MerchantRule(r"THIRD WAVE|BLUE TOKAI|CHAI POINT|CHAAYOS|COFFEE", "Coffee Shop", "Food & Dining"),
    MerchantRule(r"TRUFFLES", "Truffles", "Food & Dining"),
    MerchantRule(r"\bTOIT\b", "Toit", "Food & Dining"),
    MerchantRule(r"BYG BREWERY|SOCIAL", "SOCIAL", "Food & Dining"),
    MerchantRule(r"FAASOS|BEHRUZ|EATSURE|FRESH MENU", "Cloud Kitchen", "Food & Dining"),
    MerchantRule(r"UBER", "Uber", "Transport"),
    MerchantRule(r"\bOLA\b", "Ola", "Transport"),
    MerchantRule(r"RAPIDO", "Rapido", "Transport"),
    MerchantRule(r"NAMMA YATRI", "Namma Yatri", "Transport"),
    MerchantRule(r"\bBMTC\b|\bDMRC\b|\bMETRO\b", "Metro Rail", "Transport"),
    MerchantRule(r"INDIAN OIL|IOCL|BHARAT PETROLEUM|BPCL|HP PETROL|HPCL|\bSHELL\b", "Fuel Station", "Transport"),
    MerchantRule(r"FASTAG", "FASTag", "Transport"),
    MerchantRule(r"\bIRCTC\b", "IRCTC", "Travel"),
    MerchantRule(r"MAKEMYTRIP", "MakeMyTrip", "Travel"),
    MerchantRule(r"REDBUS", "RedBus", "Travel"),
    MerchantRule(r"GOIBIBO", "Goibibo", "Travel"),
    MerchantRule(r"AMAZON", "Amazon", "Shopping"),
    MerchantRule(r"FLIPKART", "Flipkart", "Shopping"),
    MerchantRule(r"MYNTRA", "Myntra", "Shopping"),
    MerchantRule(r"\bAJIO\b", "AJIO", "Shopping"),
    MerchantRule(r"NYKAA", "Nykaa", "Shopping"),
    MerchantRule(r"TATACLIQ|TATA CLIQ", "Tata CLiQ", "Shopping"),
    MerchantRule(r"\bIKEA\b", "IKEA", "Shopping"),
    MerchantRule(r"CROMA|RELIANCE DIGITAL", "Croma", "Shopping"),
    MerchantRule(r"NETFLIX", "Netflix", "Entertainment"),
    MerchantRule(r"SPOTIFY", "Spotify", "Entertainment"),
    MerchantRule(r"HOTSTAR", "JioHotstar", "Entertainment"),
    MerchantRule(r"BOOKMYSHOW", "BookMyShow", "Entertainment"),
    MerchantRule(r"\bPVR\b|\bINOX\b", "PVR INOX", "Entertainment"),
    MerchantRule(r"\bJIO\b", "Jio", "Bills & Utilities"),
    MerchantRule(r"AIRTEL", "Airtel", "Bills & Utilities"),
    MerchantRule(r"VODAFONE|\bVI POSTPAID\b", "Vi", "Bills & Utilities"),
    MerchantRule(r"\bBSNL\b", "BSNL", "Bills & Utilities"),
    MerchantRule(r"BESCOM|MSEB|ADANI ELECTRICITY|TATA POWER|ELECTRICITY|ELECTRIC BILL", "Electricity", "Bills & Utilities"),
    MerchantRule(r"INDANE|HP GAS|GAS BILL|\bGAIL\b", "Gas Bill", "Bills & Utilities"),
    MerchantRule(r"BWSSB|WATER BILL", "Water Bill", "Bills & Utilities"),
    MerchantRule(r"ACT FIBERNET|HATHWAY|BROADBAND", "Broadband", "Bills & Utilities"),
    MerchantRule(r"LIC OF INDIA|INSURANCE|ACKO|POLICYBAZAAR", "Insurance", "Bills & Utilities"),
    MerchantRule(r"\bRENT\b|HOUSE RENT", "Rent", "Rent"),
    MerchantRule(r"ZERODHA|GROWW|UPSTOX|MUTUAL FUND|\bSIP\b|ANGEL ONE", "Investments", "Investments"),
    MerchantRule(r"PHARMEASY|APOLLO PHARMACY|NETMEDS|TATA 1MG|\b1MG\b|MEDPLUS", "Pharmacy", "Health"),
    MerchantRule(r"APOLLO", "Apollo Hospitals", "Health"),
    MerchantRule(r"CULT\.?FIT|\bCULT\b|GYM|FITNESS", "Gym & Fitness", "Health"),
    MerchantRule(r"UDEMY|COURSERA|BYJU|UNACADEMY|SCHOOL FEE|COLLEGE FEE|TUITION", "Education", "Education"),
    MerchantRule(r"SALARY", "Salary", "Income"),
]

_COMPILED_RULES = [(rule, rule.regex()) for rule in MERCHANT_RULES]

TRANSFER_RE = re.compile(
    r"CREDIT CARD PAYMENT|CC PAYMENT|CRED CLUB|CRED PAYMENT|CREDIT CARD BILL|"
    r"SELF TRANSFER|TRANSFER TO SELF|TRANSFER TO SAVINGS|NEFT TO SELF|UPI TO SELF",
    re.IGNORECASE,
)
REFUND_RE = re.compile(r"REFUND|REVERSAL|CHARGEBACK|CASHBACK", re.IGNORECASE)
SALARY_RE = re.compile(r"SALARY|SAL CR|PAYROLL", re.IGNORECASE)

_UPI_STOPWORDS = {
    "UPI", "DR", "CR", "NEFT", "IMPS", "RTGS", "POS", "ATM", "TXN", "PAYMENT",
    "PAYMENTS", "P2M", "P2A", "BANK", "YESB", "HDFC", "ICIC", "SBIN", "UTIB",
    "KKBK", "AXIS", "BARB", "PUNB", "CNRB", "IDIB", "INB", "REF", "NO", "BY",
    "TO", "FROM", "THE", "LTD", "PVT", "LIMITED", "PRIVATE", "INDIA", "ONLINE",
    "MOBILE", "INTERNET", "TRANSFER", "SENT", "RECEIVED", "COLLECT", "REQUEST",
}


def seed_user_defaults(db: Session, user_id: int) -> dict[str, Category]:
    """Create the starter categories for a new account and return them by name."""
    existing = {
        c.name: c for c in db.scalars(select(Category).where(Category.user_id == user_id)).all()
    }
    if existing:
        return existing
    created: list[Category] = []
    for index, (name, kind, color) in enumerate(CATEGORY_SEEDS):
        category = Category(
            user_id=user_id, name=name, kind=kind, color=color, sort_order=index
        )
        db.add(category)
        created.append(category)
    db.flush()
    return {c.name: c for c in created}


def categories_by_name(db: Session, user_id: int) -> dict[str, Category]:
    rows = db.scalars(select(Category).where(Category.user_id == user_id)).all()
    return {c.name: c for c in rows}


def normalize_text(value: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^A-Z0-9]+", " ", value.upper())).strip()


def clean_description(value: str) -> str:
    return re.sub(r"\s+", " ", value.replace("\u00a0", " ")).strip()


def derive_merchant(description: str) -> str:
    """Best-effort human readable counterparty for an unrecognised narration."""
    cleaned = clean_description(description)
    if not cleaned:
        return "Unknown"
    parts = [p.strip() for p in re.split(r"[/|\\\-]+", cleaned) if p.strip()]
    for part in parts:
        words = [w for w in re.split(r"[\s_]+", part) if w]
        alpha_words = [w for w in words if w.isalpha() and len(w) > 2 and w.upper() not in _UPI_STOPWORDS]
        if alpha_words:
            candidate = " ".join(alpha_words)
            return candidate.title()[:40]
    alpha = re.sub(r"[^A-Za-z ]+", " ", cleaned)
    alpha = re.sub(r"\s+", " ", alpha).strip()
    if alpha:
        return alpha.title()[:40]
    return cleaned[:40]


def _match_builtin(text: str) -> MerchantRule | None:
    for rule, pattern in _COMPILED_RULES:
        if pattern.search(text):
            return rule
    return None


def _match_custom(
    db: Session, user_id: int, categories: dict[str, Category], description: str
) -> tuple[UserRule, Category] | None:
    normalized = normalize_text(description)
    rules = db.scalars(
        select(UserRule).where(UserRule.user_id == user_id).order_by(UserRule.id.desc())
    ).all()
    for rule in rules:
        if rule.pattern and rule.pattern in normalized:
            category = categories.get(rule.category.name)
            if category is not None:
                return rule, category
    return None


def transaction_type_for(category: Category, direction: str) -> tuple[str, bool]:
    """Return (transaction_type, default_is_excluded) for a category + direction."""
    if category.kind == "income":
        return "income", False
    if category.kind == "transfer":
        return "transfer", True
    if direction == "credit":
        return "refund", False
    return "expense", False


def categorize(
    db: Session,
    user_id: int,
    description: str,
    direction: str,
    categories: dict[str, Category] | None = None,
) -> dict:
    """Categorise a narration.

    Returns: merchant, category, transaction_type, is_excluded, matched_by.
    """
    if categories is None:
        categories = categories_by_name(db, user_id)
    cleaned = clean_description(description)
    upper = cleaned.upper()

    def fallback_category(name: str) -> Category:
        return categories.get(name) or categories.get("Other") or next(iter(categories.values()))

    # 1. Personal rules always win.
    custom = _match_custom(db, user_id, categories, cleaned)
    if custom is not None:
        rule, category = custom
        txn_type, excluded = transaction_type_for(category, direction)
        return {
            "merchant": rule.merchant,
            "category": category,
            "transaction_type": txn_type,
            "is_excluded": excluded,
            "matched_by": "custom_rule",
        }

    builtin = _match_builtin(upper)

    # 2. Transfers are never spending, regardless of the counterparty.
    if direction == "debit" and TRANSFER_RE.search(upper):
        return {
            "merchant": "Credit Card / Self Transfer",
            "category": fallback_category("Transfers"),
            "transaction_type": "transfer",
            "is_excluded": True,
            "matched_by": "transfer_rule",
        }

    if direction == "credit":
        # Money coming in.
        if SALARY_RE.search(upper):
            category = fallback_category("Income")
            return {
                "merchant": "Salary",
                "category": category,
                "transaction_type": "income",
                "is_excluded": False,
                "matched_by": "salary_rule",
            }
        if builtin is not None and builtin.category != "Income":
            category = fallback_category(builtin.category)
            if category.kind == "expense":
                return {
                    "merchant": builtin.merchant,
                    "category": category,
                    "transaction_type": "refund",
                    "is_excluded": False,
                    "matched_by": "merchant_refund_rule",
                }
            txn_type, excluded = transaction_type_for(category, direction)
            return {
                "merchant": builtin.merchant,
                "category": category,
                "transaction_type": txn_type,
                "is_excluded": excluded,
                "matched_by": "merchant_rule",
            }
        # Credits from people / unknown sources are income until the user reclassifies.
        category = fallback_category("Income")
        merchant = "Refund" if REFUND_RE.search(upper) else derive_merchant(cleaned)
        return {
            "merchant": merchant,
            "category": category,
            "transaction_type": "income",
            "is_excluded": False,
            "matched_by": "credit_default",
        }

    # 3. Debits matched to a merchant.
    if builtin is not None and builtin.category != "Income":
        category = fallback_category(builtin.category)
        txn_type, excluded = transaction_type_for(category, direction)
        return {
            "merchant": builtin.merchant,
            "category": category,
            "transaction_type": txn_type,
            "is_excluded": excluded,
            "matched_by": "merchant_rule",
        }

    return {
        "merchant": derive_merchant(cleaned),
        "category": fallback_category("Uncategorized"),
        "transaction_type": "expense",
        "is_excluded": False,
        "matched_by": "unmatched",
    }


def make_rule_pattern(merchant: str, description: str) -> str:
    normalized_merchant = normalize_text(merchant)
    if 3 <= len(normalized_merchant) <= 60:
        return normalized_merchant
    words = normalize_text(description).split()[:6]
    return " ".join(words)


def remember_rule(
    db: Session, user_id: int, description: str, merchant: str, category: Category
) -> UserRule | None:
    pattern = make_rule_pattern(merchant, description)
    if not pattern:
        return None
    existing = db.scalar(
        select(UserRule).where(UserRule.user_id == user_id, UserRule.pattern == pattern)
    )
    if existing is not None:
        existing.merchant = merchant
        existing.category_id = category.id
        return existing
    rule = UserRule(
        user_id=user_id, pattern=pattern, merchant=merchant, category_id=category.id
    )
    db.add(rule)
    return rule
