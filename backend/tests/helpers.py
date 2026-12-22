from __future__ import annotations

import csv
import io

from sqlalchemy import select

from app.db import SessionLocal
from app.models import Category

DEFAULT_HEADER = [
    "Txn Date",
    "Narration",
    "Withdrawal Amt.",
    "Deposit Amt.",
    "Closing Balance",
]


def make_csv(rows: list[list[str]], header: list[str] | None = None, preamble: bool = True) -> bytes:
    output = io.StringIO()
    writer = csv.writer(output)
    if preamble:
        writer.writerow(["Test Bank Limited - Account Statement"])
        writer.writerow(["Account Number: XXXXXX1234"])
        writer.writerow([])
    writer.writerow(header or DEFAULT_HEADER)
    writer.writerows(rows)
    return output.getvalue().encode("utf-8")


def upload_csv(
    client,
    headers: dict[str, str],
    account_id: int,
    content: bytes,
    filename: str = "statement.csv",
):
    return client.post(
        "/api/imports/upload",
        headers=headers,
        data={"account_id": str(account_id)},
        files={"file": (filename, content, "text/csv")},
    )


def create_account(client, headers: dict[str, str], name: str = "Test Savings") -> int:
    response = client.post(
        "/api/accounts",
        headers=headers,
        json={"name": name, "bank_name": "Test Bank", "account_last4": "1234"},
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


def category_id_for(client, headers: dict[str, str], name: str) -> int:
    response = client.get("/api/categories", headers=headers)
    assert response.status_code == 200
    for category in response.json():
        if category["name"] == name:
            return category["id"]
    raise AssertionError(f"Category {name!r} not found")


def create_transaction(
    client,
    headers: dict[str, str],
    *,
    date: str,
    description: str,
    amount_paise: int,
    category_name: str,
    direction: str = "debit",
    merchant: str | None = None,
    account_id: int | None = None,
):
    payload = {
        "date": date,
        "description": description,
        "amount_paise": amount_paise,
        "direction": direction,
        "category_id": category_id_for(client, headers, category_name),
    }
    if merchant is not None:
        payload["merchant"] = merchant
    if account_id is not None:
        payload["account_id"] = account_id
    response = client.post("/api/transactions", headers=headers, json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def category_names_in_db() -> set[str]:
    with SessionLocal() as db:
        return {name for (name,) in db.execute(select(Category.name)).all()}
