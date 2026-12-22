from datetime import date
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.db import get_db
from app.deps import get_current_user
from app.models import BankAccount, Category, Split, Transaction, User
from app.schemas import (
    TransactionCreate,
    TransactionListOut,
    TransactionOut,
    TransactionUpdate,
)
from app.services.categorizer import (
    categorize,
    categories_by_name,
    clean_description,
    remember_rule,
    transaction_type_for,
)
from app.services.dates import month_bounds, month_key
from app.services.serializers import transaction_out

router = APIRouter(prefix="/api/transactions", tags=["transactions"])

_TXN_OPTIONS = (
    selectinload(Transaction.split).selectinload(Split.shares),
)


def _available_months(db: Session, user_id: int) -> list[str]:
    dates = db.scalars(select(Transaction.date).where(Transaction.user_id == user_id)).all()
    months = {month_key(d) for d in dates}
    months.add(month_key(date.today()))
    return sorted(months, reverse=True)


def _get_transaction(db: Session, user_id: int, transaction_id: int) -> Transaction:
    txn = db.scalar(
        select(Transaction)
        .where(Transaction.id == transaction_id, Transaction.user_id == user_id)
        .options(*_TXN_OPTIONS)
    )
    if txn is None:
        raise HTTPException(status_code=404, detail="Transaction not found.")
    return txn


def _get_category(db: Session, user_id: int, category_id: int) -> Category:
    category = db.scalar(
        select(Category).where(Category.id == category_id, Category.user_id == user_id)
    )
    if category is None:
        raise HTTPException(status_code=400, detail="Choose a valid category.")
    return category


@router.get("", response_model=TransactionListOut)
def list_transactions(
    month: str | None = Query(default=None),
    category_id: int | None = Query(default=None),
    txn_type: str | None = Query(default=None, alias="type"),
    needs_category: bool = Query(default=False),
    search: str | None = Query(default=None, max_length=120),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TransactionListOut:
    conditions = [Transaction.user_id == user.id]

    if month:
        try:
            start, next_start, _ = month_bounds(month)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        conditions.append(Transaction.date >= start)
        conditions.append(Transaction.date < next_start)

    if category_id is not None:
        conditions.append(Transaction.category_id == category_id)

    if txn_type:
        if txn_type not in {"expense", "income", "transfer", "refund"}:
            raise HTTPException(status_code=400, detail="Invalid transaction type filter.")
        conditions.append(Transaction.transaction_type == txn_type)

    if needs_category:
        conditions.append(Transaction.category.has(Category.name == "Uncategorized"))

    if search and search.strip():
        needle = f"%{search.strip().lower()}%"
        conditions.append(
            or_(
                func.lower(Transaction.merchant).like(needle),
                func.lower(Transaction.description_clean).like(needle),
                func.lower(Transaction.description_raw).like(needle),
            )
        )

    total = db.scalar(select(func.count(Transaction.id)).where(*conditions)) or 0
    items = db.scalars(
        select(Transaction)
        .where(*conditions)
        .options(*_TXN_OPTIONS)
        .order_by(Transaction.date.desc(), Transaction.id.desc())
        .limit(limit)
        .offset(offset)
    ).all()

    return TransactionListOut(
        items=[transaction_out(t) for t in items],
        total=total,
        limit=limit,
        offset=offset,
        months=_available_months(db, user.id),
    )


@router.post("", response_model=TransactionOut, status_code=status.HTTP_201_CREATED)
def create_transaction(
    payload: TransactionCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TransactionOut:
    categories = categories_by_name(db, user.id)
    if payload.category_id in {c.id for c in categories.values()}:
        category = next(c for c in categories.values() if c.id == payload.category_id)
    else:
        raise HTTPException(status_code=400, detail="Choose a valid category.")

    account: BankAccount | None = None
    if payload.account_id is not None:
        account = db.scalar(
            select(BankAccount).where(
                BankAccount.id == payload.account_id, BankAccount.user_id == user.id
            )
        )
        if account is None:
            raise HTTPException(status_code=400, detail="Choose a valid account.")
    else:
        account = db.scalar(
            select(BankAccount).where(BankAccount.user_id == user.id).order_by(BankAccount.id)
        )
        if account is None:
            account = BankAccount(
                user_id=user.id, name="Primary Account", bank_name="Manual Entries"
            )
            db.add(account)
            db.flush()

    suggestion = categorize(db, user.id, payload.description, payload.direction, categories)
    merchant = payload.merchant or suggestion["merchant"]
    txn_type, default_excluded = transaction_type_for(category, payload.direction)
    is_excluded = payload.is_excluded if payload.is_excluded is not None else default_excluded

    txn = Transaction(
        user_id=user.id,
        account_id=account.id,
        date=payload.date,
        description_raw=payload.description,
        description_clean=clean_description(payload.description),
        merchant=merchant,
        amount_paise=payload.amount_paise,
        direction=payload.direction,
        transaction_type=txn_type,
        category_id=category.id,
        is_excluded=is_excluded,
        is_manual=True,
        dedupe_hash=f"manual:{uuid4().hex}",
    )
    txn.account = account
    txn.category = category
    db.add(txn)
    db.commit()
    return transaction_out(_get_transaction(db, user.id, txn.id))


@router.patch("/{transaction_id}", response_model=TransactionOut)
def update_transaction(
    transaction_id: int,
    payload: TransactionUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TransactionOut:
    txn = _get_transaction(db, user.id, transaction_id)
    fields = payload.model_fields_set

    if "category_id" in fields and payload.category_id is not None:
        category = _get_category(db, user.id, payload.category_id)
        if category.id != txn.category_id:
            txn.category = category
            txn.transaction_type, default_excluded = transaction_type_for(category, txn.direction)
            txn.is_excluded = default_excluded
    else:
        category = txn.category

    if "merchant" in fields and payload.merchant is not None:
        txn.merchant = payload.merchant.strip()

    if "is_excluded" in fields and payload.is_excluded is not None:
        txn.is_excluded = payload.is_excluded

    if payload.remember and ("category_id" in fields or "merchant" in fields):
        remember_rule(db, user.id, txn.description_clean, txn.merchant, category)

    db.commit()
    return transaction_out(_get_transaction(db, user.id, txn.id))


@router.delete("/{transaction_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_transaction(
    transaction_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    txn = _get_transaction(db, user.id, transaction_id)
    db.delete(txn)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
