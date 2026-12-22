from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.db import get_db
from app.deps import get_current_user
from app.models import Settlement, Split, SplitShare, Transaction, User
from app.schemas import (
    BalancesOut,
    SettlementCreate,
    SettlementOut,
    SplitCreate,
    SplitOut,
    SplitShareIn,
    SplitUpdate,
)
from app.services.ledger import canonical_person, compute_balances
from app.services.serializers import split_out

router = APIRouter(prefix="/api/splits", tags=["splits"])

_RESERVED_NAMES = {"me", "you", "myself", "self"}


def _load_split(db: Session, user_id: int, split_id: int) -> Split:
    split = db.scalar(
        select(Split)
        .where(Split.id == split_id, Split.user_id == user_id)
        .options(selectinload(Split.shares))
    )
    if split is None:
        raise HTTPException(status_code=404, detail="Split not found.")
    return split


def _prepare_shares(total_paise: int, shares: list[SplitShareIn]) -> tuple[list[SplitShare], int]:
    seen: set[str] = set()
    prepared: list[SplitShare] = []
    others_total = 0

    for share_in in shares:
        name = canonical_person(share_in.member_name)
        if not name:
            raise HTTPException(status_code=400, detail="Each member needs a name.")
        key = name.casefold()
        if key in _RESERVED_NAMES:
            raise HTTPException(
                status_code=400,
                detail="Add only the people you are splitting with. Your share is calculated automatically.",
            )
        if key in seen:
            raise HTTPException(status_code=400, detail=f"{name} is listed more than once.")
        seen.add(key)
        if share_in.share_paise <= 0:
            raise HTTPException(status_code=400, detail="Each person's share must be more than zero.")
        others_total += share_in.share_paise
        prepared.append(
            SplitShare(member_name=name, is_me=False, share_paise=share_in.share_paise)
        )

    my_share = total_paise - others_total
    if my_share <= 0:
        raise HTTPException(
            status_code=400,
            detail="Friends' shares must add up to less than the total bill.",
        )
    prepared.append(SplitShare(member_name="You", is_me=True, share_paise=my_share))
    return prepared, my_share


def _format_inr(paise: int) -> str:
    rupees = paise / 100
    if paise % 100 == 0:
        return f"₹{rupees:,.0f}"
    return f"₹{rupees:,.2f}"


# ---------------------------------------------------------------------------
# Static paths first (before /{split_id})
# ---------------------------------------------------------------------------

@router.get("/balances", response_model=BalancesOut)
def get_balances(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> BalancesOut:
    data = compute_balances(db, user.id)
    return BalancesOut(
        total_outstanding_paise=data["total_outstanding_paise"],
        total_split_paise=data["total_split_paise"],
        total_my_share_paise=data["total_my_share_paise"],
        total_others_share_paise=data["total_others_share_paise"],
        total_settled_paise=data["total_settled_paise"],
        people=data["people"],
        settlements=[SettlementOut.model_validate(s) for s in data["settlements"]],
    )


@router.post("/settlements", response_model=SettlementOut, status_code=status.HTTP_201_CREATED)
def create_settlement(
    payload: SettlementCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SettlementOut:
    person = canonical_person(payload.person_name)
    data = compute_balances(db, user.id)
    match = next((p for p in data["people"] if p["person_name"].casefold() == person.casefold()), None)
    if match is None or match["balance_paise"] <= 0:
        raise HTTPException(status_code=400, detail=f"{person} doesn't have an outstanding balance.")
    if payload.amount_paise > match["balance_paise"]:
        raise HTTPException(
            status_code=400,
            detail=(
                f"That's more than {person} owes. Outstanding balance is "
                f"{_format_inr(match['balance_paise'])}."
            ),
        )
    settlement = Settlement(
        user_id=user.id,
        person_name=person,
        amount_paise=payload.amount_paise,
        date=payload.date,
        note=payload.note.strip(),
    )
    db.add(settlement)
    db.commit()
    db.refresh(settlement)
    return SettlementOut.model_validate(settlement)


@router.delete("/settlements/{settlement_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_settlement(
    settlement_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    settlement = db.scalar(
        select(Settlement).where(Settlement.id == settlement_id, Settlement.user_id == user.id)
    )
    if settlement is None:
        raise HTTPException(status_code=404, detail="Settlement not found.")
    db.delete(settlement)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Splits
# ---------------------------------------------------------------------------

@router.get("", response_model=list[SplitOut])
def list_splits(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[SplitOut]:
    splits = db.scalars(
        select(Split)
        .join(Transaction, Split.transaction_id == Transaction.id)
        .where(Split.user_id == user.id)
        .options(selectinload(Split.shares))
        .order_by(Transaction.date.desc(), Split.id.desc())
    ).all()
    return [split_out(s) for s in splits]


@router.post("", response_model=SplitOut, status_code=status.HTTP_201_CREATED)
def create_split(
    payload: SplitCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SplitOut:
    txn = db.scalar(
        select(Transaction)
        .where(Transaction.id == payload.transaction_id, Transaction.user_id == user.id)
        .options(selectinload(Transaction.split))
    )
    if txn is None:
        raise HTTPException(status_code=404, detail="Transaction not found.")
    if txn.split is not None:
        raise HTTPException(status_code=409, detail="This transaction has already been split.")
    if txn.transaction_type != "expense" or txn.is_excluded or txn.direction != "debit":
        raise HTTPException(
            status_code=400,
            detail="Only expense transactions can be split. Change the category first if needed.",
        )

    shares, my_share = _prepare_shares(txn.amount_paise, payload.shares)
    split = Split(
        user_id=user.id,
        transaction_id=txn.id,
        note=payload.note.strip(),
        total_paise=txn.amount_paise,
        shares=shares,
    )
    db.add(split)
    db.commit()
    return split_out(_load_split(db, user.id, split.id))


@router.patch("/{split_id}", response_model=SplitOut)
def update_split(
    split_id: int,
    payload: SplitUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SplitOut:
    split = _load_split(db, user.id, split_id)
    if payload.note is not None:
        split.note = payload.note.strip()
    if payload.shares is not None:
        shares, _ = _prepare_shares(split.total_paise, payload.shares)
        split.shares.clear()
        split.shares.extend(shares)
    db.commit()
    return split_out(_load_split(db, user.id, split.id))


@router.delete("/{split_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_split(
    split_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    split = _load_split(db, user.id, split_id)
    db.delete(split)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
