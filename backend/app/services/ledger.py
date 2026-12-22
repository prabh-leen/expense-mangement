from __future__ import annotations

from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import Settlement, Split


def canonical_person(name: str) -> str:
    cleaned = " ".join(name.split())
    return " ".join(
        part[:1].upper() + part[1:].lower() if part else part for part in cleaned.split(" ")
    )


def split_my_share(split: Split) -> int:
    return sum(share.share_paise for share in split.shares if share.is_me)


def compute_balances(db: Session, user_id: int) -> dict:
    splits = db.scalars(
        select(Split)
        .where(Split.user_id == user_id)
        .options(selectinload(Split.shares), selectinload(Split.transaction))
    ).all()
    settlements = db.scalars(
        select(Settlement)
        .where(Settlement.user_id == user_id)
        .order_by(Settlement.date.desc(), Settlement.id.desc())
    ).all()

    owed: dict[str, int] = defaultdict(int)
    settled: dict[str, int] = defaultdict(int)
    display_names: dict[str, str] = {}

    total_split = 0
    total_my_share = 0
    total_others = 0

    for split in splits:
        # Even if the transaction is later excluded from spending, the money a
        # friend owes for their share is still owed.
        total_split += split.total_paise
        my_share = 0
        for share in split.shares:
            if share.is_me:
                my_share += share.share_paise
            else:
                key = share.member_name.casefold()
                display_names.setdefault(key, canonical_person(share.member_name))
                owed[key] += share.share_paise
        total_my_share += my_share
        total_others += split.total_paise - my_share

    total_settled = 0
    for settlement in settlements:
        key = settlement.person_name.casefold()
        display_names.setdefault(key, canonical_person(settlement.person_name))
        settled[key] += settlement.amount_paise
        total_settled += settlement.amount_paise

    people = []
    for key, name in display_names.items():
        owed_paise = owed.get(key, 0)
        settled_paise = settled.get(key, 0)
        balance = owed_paise - settled_paise
        if owed_paise == 0 and settled_paise == 0:
            continue
        people.append(
            {
                "person_name": name,
                "owed_paise": owed_paise,
                "settled_paise": settled_paise,
                "balance_paise": balance,
            }
        )
    people.sort(key=lambda p: (-p["balance_paise"], p["person_name"]))

    return {
        "total_outstanding_paise": sum(max(p["balance_paise"], 0) for p in people),
        "total_split_paise": total_split,
        "total_my_share_paise": total_my_share,
        "total_others_share_paise": total_others,
        "total_settled_paise": total_settled,
        "people": people,
        "settlements": settlements,
    }
