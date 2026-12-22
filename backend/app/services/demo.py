"""Deterministic demo workspace so the app is immediately explorable."""

from __future__ import annotations

import hashlib
import random
from collections import Counter
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import (
    BankAccount,
    Category,
    Settlement,
    Split,
    SplitShare,
    Transaction,
    User,
)
from app.services.categorizer import (
    categorize,
    clean_description,
    normalize_text,
    seed_user_defaults,
    transaction_type_for,
)
from app.services.dates import month_key, shift_month

DEMO_EMAIL = "demo@paisa.app"
DEMO_PASSWORD = "demo1234"
DEMO_NAME = "Aarav Sharma"


def _seed_month(
    db: Session,
    user: User,
    account: BankAccount,
    categories: dict[str, Category],
    month: str,
    today: date,
) -> None:
    is_current = month == month_key(today)
    max_day = today.day if is_current else 28
    rng = random.Random(f"paisa-demo-{month}")
    counts: Counter[str] = Counter()
    year, month_number = int(month[:4]), int(month[5:7])

    def day_of(day: int) -> date:
        if is_current:
            # Compress the month's schedule into the days elapsed so far, so the
            # demo never shows future-dated spending or piles everything on today.
            scaled = int(round(day * max_day / 28))
            return date(year, month_number, max(1, min(max_day, scaled)))
        return date(year, month_number, max(1, min(day, max_day)))

    def add(
        day: int,
        description: str,
        amount: int,
        direction: str = "debit",
        category_name: str | None = None,
        is_excluded: bool | None = None,
    ) -> Transaction:
        txn_date = day_of(day)
        normalized = normalize_text(description)[:180]
        base = f"seed|acc{account.id}|{txn_date.isoformat()}|{direction}|{amount * 100}|{normalized}"
        occurrence = counts[base]
        counts[base] += 1
        dedupe_hash = hashlib.sha256(f"{base}|{occurrence}".encode("utf-8")).hexdigest()

        if category_name is not None:
            category = categories[category_name]
            txn_type, default_excluded = transaction_type_for(category, direction)
            merchant = category_name
            excluded = default_excluded if is_excluded is None else is_excluded
        else:
            suggestion = categorize(db, user.id, description, direction, categories)
            category = suggestion["category"]
            txn_type = suggestion["transaction_type"]
            merchant = suggestion["merchant"]
            excluded = suggestion["is_excluded"] if is_excluded is None else is_excluded

        txn = Transaction(
            user_id=user.id,
            account_id=account.id,
            date=txn_date,
            description_raw=description,
            description_clean=clean_description(description),
            merchant=merchant,
            amount_paise=amount * 100,
            direction=direction,
            transaction_type=txn_type,
            category_id=category.id,
            is_excluded=excluded,
            is_manual=False,
            dedupe_hash=dedupe_hash,
        )
        db.add(txn)
        return txn

    # --- Salary and fixed commitments -------------------------------------
    add(1, "NEFT CR ACME TECHNOLOGIES SALARY", 125000, "credit")
    add(3, "UPI/DR/RENT/RAHUL VERMA/RENT", 28000)
    add(5, "UPI/DR/ZERODHA BROKING/MUTUAL FUND", 10000)
    add(8, f"UPI/DR/BESCOM ELECTRICITY BILL/{rng.randint(110000, 180000)}", rng.randrange(1240, 1890, 20))
    add(10, "UPI/DR/JIO PLATFORMS/PAYMENT", 349)
    add(12, "ACH D- NETFLIX ENTERTAINMENT", 649)
    add(15, "UPI/DR/SPOTIFY INDIA/PAYMENT", 119)
    add(18, "UPI/DR/CRED CLUB/CREDIT CARD", 14500)

    # --- Everyday spending ------------------------------------------------
    for day, amount in zip([2, 7, 10, 16, 19, 23, 28], [rng.randrange(380, 1400, 20) for _ in range(7)]):
        add(day, f"UPI/DR/{rng.randint(400000000000, 499999999999)}/ZEPTO MARKETPLACE/YESB/PAYMENT", amount)
    for day, amount in zip([4, 11, 20, 26], [rng.randrange(320, 940, 20) for _ in range(4)]):
        add(day, f"UPI/DR/{rng.randint(400000000000, 499999999999)}/ZOMATO LIMITED/HDFC/ORDER", amount)
    for day, amount in zip([6, 21], [rng.randrange(280, 720, 20) for _ in range(2)]):
        add(day, f"UPI/DR/{rng.randint(400000000000, 499999999999)}/SWIGGY/ICIC/ORDER", amount)
    for day, amount in zip([5, 22], [rng.randrange(320, 920, 20) for _ in range(2)]):
        add(day, f"UPI/DR/{rng.randint(400000000000, 499999999999)}/BLINKIT/ICIC/GROCERIES", amount)
    add(12, "UPI/DR/BIGBASKET INNOVATIVE RETAIL/YESB", rng.randrange(1280, 2280, 40))
    for day, amount in zip([3, 9, 17, 24], [rng.randrange(110, 460, 10) for _ in range(4)]):
        add(day, f"UPI/DR/{rng.randint(400000000000, 499999999999)}/UBER INDIA/UTIB/RIDE", amount)
    add(13, "UPI/DR/OLA MONEY/ICIC/RIDE", rng.randrange(90, 260, 10))
    for day, amount in zip([6, 20], [rng.randrange(50, 130, 10) for _ in range(2)]):
        add(day, f"UPI/DR/{rng.randint(400000000000, 499999999999)}/RAPIDO/YESB/RIDE", amount)
    for day, amount in zip([2, 8, 15, 21], [rng.randrange(180, 400, 10) for _ in range(4)]):
        add(day, "UPI/DR/THIRD WAVE COFFEE/HDFC/PAYMENT", amount)
    for day, amount in zip([9, 19], [rng.randrange(700, 3000, 100) for _ in range(2)]):
        add(day, f"UPI/DR/AMAZON PAY INDIA/YESB/{rng.randint(100000000000, 999999999999)}", amount)
    add(16, "UPI/DR/FLIPKART INTERNET/ICIC/ORDER", rng.randrange(900, 2400, 100))
    add(23, "UPI/DR/MYNTRA DESIGNS/HDFC/ORDER", rng.randrange(1200, 2600, 100))
    add(11, "UPI/DR/PHARMEASY/ICIC/ORDER", rng.randrange(320, 760, 20))
    add(13, "UPI/DR/BOOKMYSHOW/YESB/TICKETS", rng.randrange(480, 880, 20))
    add(17, "UPI/CR/ZOMATO REFUND/REFUND", rng.randrange(180, 320, 5), "credit")

    # --- Splits for the current month (also shown on the split bills page) ---
    if is_current:
        trip = add(8, "UPI/DR/MAKEMYTRIP INDIA/UTIB/BOOKING", 15000)
        db.flush()
        db.add(
            Split(
                user_id=user.id,
                transaction_id=trip.id,
                note="Goa trip flights",
                total_paise=15000 * 100,
                shares=[
                    SplitShare(member_name="Priya", is_me=False, share_paise=3750 * 100),
                    SplitShare(member_name="Neha", is_me=False, share_paise=3750 * 100),
                    SplitShare(member_name="You", is_me=True, share_paise=7500 * 100),
                ],
            )
        )
        dinner = add(14, "POS 46151234 ZOMATO LTD", 2200)
        db.flush()
        db.add(
            Split(
                user_id=user.id,
                transaction_id=dinner.id,
                note="Sunday dinner at home",
                total_paise=2200 * 100,
                shares=[
                    SplitShare(member_name="Priya", is_me=False, share_paise=550 * 100),
                    SplitShare(member_name="Rohan", is_me=False, share_paise=550 * 100),
                    SplitShare(member_name="You", is_me=True, share_paise=1100 * 100),
                ],
            )
        )
        db.add(
            Settlement(
                user_id=user.id,
                person_name="Priya",
                amount_paise=2000 * 100,
                date=day_of(18),
                note="UPI transfer",
            )
        )
        db.add(
            Settlement(
                user_id=user.id,
                person_name="Rohan",
                amount_paise=550 * 100,
                date=day_of(19),
                note="Settled in full",
            )
        )


def seed_demo(db: Session) -> None:
    existing = db.scalar(select(User).where(User.email == DEMO_EMAIL))
    if existing is not None:
        return

    user = User(email=DEMO_EMAIL, name=DEMO_NAME, password_hash=hash_password(DEMO_PASSWORD))
    db.add(user)
    db.flush()
    categories = seed_user_defaults(db, user.id)
    account = BankAccount(
        user_id=user.id, name="HDFC Savings", bank_name="HDFC Bank", account_last4="4821"
    )
    db.add(account)
    db.flush()

    today = date.today()
    current_month = month_key(today)
    for offset in (2, 1, 0):
        _seed_month(db, user, account, categories, shift_month(current_month, -offset), today)

    db.commit()
