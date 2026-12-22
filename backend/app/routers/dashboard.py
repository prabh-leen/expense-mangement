from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.db import get_db
from app.deps import get_current_user
from app.models import Split, Transaction, User
from app.schemas import (
    CategorySpend,
    DailySpend,
    DashboardOut,
    MerchantSpend,
    MonthTotals,
    PreviousMonthTotals,
)
from app.services.dates import month_bounds, month_key, shift_month
from app.services.ledger import compute_balances
from app.services.serializers import transaction_out

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


def _txn_options():
    return selectinload(Transaction.split).selectinload(Split.shares)


def _aggregate(transactions: list[Transaction]) -> dict:
    """Compute spending figures.

    Rules:
    - income is never spending
    - transfers and excluded transactions are ignored
    - a split expense counts only the user's share as spending
    - refunds reduce spending in their category instead of counting as income
    """
    category_totals: dict[int, dict] = {}
    merchant_totals: dict[tuple[str, int], dict] = {}
    daily_totals: dict[date, int] = defaultdict(int)

    total_income = 0
    split_recovered = 0
    expense_count = 0
    uncategorised_count = 0

    for txn in transactions:
        if txn.is_excluded or txn.transaction_type == "transfer":
            continue

        if txn.transaction_type == "income":
            total_income += txn.amount_paise
            continue

        if txn.transaction_type == "refund":
            effective = -txn.amount_paise
            is_expense = False
        else:
            others_share = 0
            if txn.split is not None:
                others_share = sum(
                    share.share_paise for share in txn.split.shares if not share.is_me
                )
            effective = txn.amount_paise - others_share
            split_recovered += others_share
            if effective <= 0:
                continue
            is_expense = True
            expense_count += 1
            if txn.category.name == "Uncategorized":
                uncategorised_count += 1

        cat = category_totals.setdefault(
            txn.category_id,
            {
                "category_id": txn.category_id,
                "name": txn.category.name,
                "color": txn.category.color,
                "amount_paise": 0,
                "transaction_count": 0,
            },
        )
        cat["amount_paise"] += effective
        if is_expense:
            cat["transaction_count"] += 1

        merchant_key = (txn.merchant.casefold(), txn.category_id)
        merchant = merchant_totals.setdefault(
            merchant_key,
            {
                "merchant": txn.merchant,
                "category_name": txn.category.name,
                "category_color": txn.category.color,
                "amount_paise": 0,
                "transaction_count": 0,
            },
        )
        merchant["amount_paise"] += effective
        if is_expense:
            merchant["transaction_count"] += 1

        daily_totals[txn.date] += effective

    categories = [c for c in category_totals.values() if c["amount_paise"] > 0]
    categories.sort(key=lambda c: (-c["amount_paise"], c["name"]))
    total_spent = sum(c["amount_paise"] for c in categories)

    for category in categories:
        category["percentage"] = (
            round(category["amount_paise"] / total_spent * 100, 1) if total_spent else 0.0
        )

    merchants = [m for m in merchant_totals.values() if m["amount_paise"] > 0]
    merchants.sort(key=lambda m: (-m["amount_paise"], m["merchant"]))
    merchants = merchants[:6]
    for merchant in merchants:
        merchant["percentage"] = (
            round(merchant["amount_paise"] / total_spent * 100, 1) if total_spent else 0.0
        )

    return {
        "total_spent_paise": total_spent,
        "total_income_paise": total_income,
        "net_paise": total_income - total_spent,
        "transaction_count": expense_count,
        "split_recovered_paise": split_recovered,
        "uncategorised_count": uncategorised_count,
        "categories": categories,
        "merchants": merchants,
        "daily_totals": dict(daily_totals),
    }


def _month_transactions(db: Session, user_id: int, start: date, end_exclusive: date) -> list[Transaction]:
    return list(
        db.scalars(
            select(Transaction)
            .where(
                Transaction.user_id == user_id,
                Transaction.date >= start,
                Transaction.date < end_exclusive,
            )
            .options(_txn_options())
            .order_by(Transaction.date.desc(), Transaction.id.desc())
        ).all()
    )


@router.get("", response_model=DashboardOut)
def get_dashboard(
    month: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DashboardOut:
    today = date.today()
    current_month = month_key(today)
    selected_month = month or current_month
    try:
        start, next_start, month_end = month_bounds(selected_month)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    transactions = _month_transactions(db, user.id, start, next_start)
    aggregate = _aggregate(transactions)

    previous_month = shift_month(selected_month, -1)
    prev_start, prev_next, _ = month_bounds(previous_month)
    prev_transactions = _month_transactions(db, user.id, prev_start, prev_next)
    prev_aggregate = _aggregate(prev_transactions)

    # Daily series: up to today for the current month, full month otherwise.
    if selected_month == current_month:
        series_end = today
    else:
        series_end = month_end
    daily: list[DailySpend] = []
    day = start
    while day <= series_end:
        daily.append(
            DailySpend(
                date=day, amount_paise=max(0, aggregate["daily_totals"].get(day, 0))
            )
        )
        day += timedelta(days=1)

    all_dates = db.scalars(select(Transaction.date).where(Transaction.user_id == user.id)).all()
    months = {month_key(d) for d in all_dates}
    months.add(current_month)
    sorted_months = sorted(months, reverse=True)

    balances = compute_balances(db, user.id)

    return DashboardOut(
        month=selected_month,
        current_month=current_month,
        months=sorted_months,
        summary=MonthTotals(
            total_spent_paise=aggregate["total_spent_paise"],
            total_income_paise=aggregate["total_income_paise"],
            net_paise=aggregate["net_paise"],
            transaction_count=aggregate["transaction_count"],
            split_recovered_paise=aggregate["split_recovered_paise"],
        ),
        previous=PreviousMonthTotals(
            month=previous_month,
            total_spent_paise=prev_aggregate["total_spent_paise"],
            total_income_paise=prev_aggregate["total_income_paise"],
            net_paise=prev_aggregate["net_paise"],
        ),
        categories=[CategorySpend(**c) for c in aggregate["categories"]],
        merchants=[MerchantSpend(**m) for m in aggregate["merchants"]],
        daily=daily,
        recent_transactions=[transaction_out(t) for t in transactions[:5]],
        uncategorised_count=aggregate["uncategorised_count"],
        owed_to_you_paise=balances["total_outstanding_paise"],
    )
