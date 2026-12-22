from __future__ import annotations

import csv
import hashlib
import io
from collections import Counter
from datetime import date
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db import get_db
from app.deps import get_current_user
from app.models import BankAccount, Category, StatementImport, Transaction, User, utcnow
from app.schemas import (
    ImportCommitIn,
    ImportCommitOut,
    ImportOut,
    ImportPreviewOut,
)
from app.services.categorizer import (
    categorize,
    categories_by_name,
    clean_description,
    normalize_text,
    transaction_type_for,
)
from app.services.parser import (
    ParsedRow,
    SUPPORTED_EXTENSIONS,
    StatementParseError,
    file_extension,
    parse_statement,
)
from app.services.serializers import import_out, import_preview_out

router = APIRouter(prefix="/api/imports", tags=["imports"])


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _get_account(db: Session, user_id: int, account_id: int) -> BankAccount:
    account = db.scalar(
        select(BankAccount).where(BankAccount.id == account_id, BankAccount.user_id == user_id)
    )
    if account is None:
        raise HTTPException(status_code=400, detail="Choose a valid bank account.")
    return account


def _get_import(db: Session, user_id: int, import_id: int) -> StatementImport:
    record = db.scalar(
        select(StatementImport).where(
            StatementImport.id == import_id, StatementImport.user_id == user_id
        )
    )
    if record is None:
        raise HTTPException(status_code=404, detail="Import not found.")
    return record


def _build_pending_rows(
    db: Session, user_id: int, account_id: int, rows: list[ParsedRow]
) -> list[dict]:
    categories = categories_by_name(db, user_id)
    existing_hashes = set(
        db.scalars(select(Transaction.dedupe_hash).where(Transaction.user_id == user_id)).all()
    )
    occurrences: Counter[str] = Counter()
    pending: list[dict] = []

    for index, row in enumerate(rows):
        normalized = normalize_text(row.description)[:180]
        base = f"acc{account_id}|{row.date.isoformat()}|{row.direction}|{row.amount_paise}|{normalized}"
        occurrence = occurrences[base]
        occurrences[base] += 1
        dedupe_hash = hashlib.sha256(f"{base}|{occurrence}".encode("utf-8")).hexdigest()

        suggestion = categorize(db, user_id, row.description, row.direction, categories)
        category: Category = suggestion["category"]
        pending.append(
            {
                "row_index": index,
                "date": row.date.isoformat(),
                "description_raw": row.description,
                "description_clean": clean_description(row.description),
                "merchant": suggestion["merchant"],
                "amount_paise": row.amount_paise,
                "direction": row.direction,
                "category_id": category.id,
                "category_name": category.name,
                "category_color": category.color,
                "transaction_type": suggestion["transaction_type"],
                "is_excluded": bool(suggestion["is_excluded"]),
                "dedupe_hash": dedupe_hash,
                "duplicate": dedupe_hash in existing_hashes,
            }
        )
    return pending


def _summarise_rows(record: StatementImport, pending: list[dict]) -> None:
    record.row_count = len(pending)
    record.debit_count = sum(1 for r in pending if r["direction"] == "debit")
    record.credit_count = sum(1 for r in pending if r["direction"] == "credit")
    record.total_debit_paise = sum(r["amount_paise"] for r in pending if r["direction"] == "debit")
    record.total_credit_paise = sum(r["amount_paise"] for r in pending if r["direction"] == "credit")
    record.duplicate_count = sum(1 for r in pending if r.get("duplicate"))


# ---------------------------------------------------------------------------
# Sample statement (public download for trying the importer)
# ---------------------------------------------------------------------------

@router.get("/sample-statement.csv")
def sample_statement() -> Response:
    today = date.today()

    def day_of(day: int) -> date:
        return date(today.year, today.month, min(day, today.day))

    rows: list[tuple[date, str, str, str, str]] = [
        (day_of(1), "NEFT CR ACME TECHNOLOGIES SALARY", "", "1,25,000.00", "1,42,000.00"),
        (day_of(2), "UPI/DR/408812345671/RENT/RAHUL VERMA/RENT", "28,000.00", "", "1,14,000.00"),
        (day_of(3), "UPI/DR/408812345672/ZEPTO MARKETPLACE/YESB/PAYMENT", "1,248.00", "", "1,12,752.00"),
        (day_of(4), "UPI/DR/408812345673/SWIGGY/ICIC/ORDER", "486.00", "", "1,12,266.00"),
        (day_of(5), "POS 46151234 ZOMATO LTD", "742.00", "", "1,11,524.00"),
        (day_of(6), "UPI/DR/408812345675/UBER INDIA/UTIB/RIDE", "318.00", "", "1,11,206.00"),
        (day_of(7), "UPI/DR/408812345676/THIRD WAVE COFFEE/HDFC", "420.00", "", "1,10,786.00"),
        (day_of(8), "UPI/DR/408812345677/AMAZON PAY INDIA/YESB", "2,499.00", "", "1,08,287.00"),
        (day_of(9), "ACH D- NETFLIX ENTERTAINMENT", "649.00", "", "1,07,638.00"),
        (day_of(10), "UPI/DR/408812345679/JIO PLATFORMS/PAYMENT", "349.00", "", "1,07,289.00"),
        (day_of(11), "UPI/DR/408812345680/BESCOM ELECTRICITY BILL", "1,640.00", "", "1,05,649.00"),
        (day_of(12), "UPI/DR/408812345681/CRED CLUB/CREDIT CARD", "9,500.00", "", "96,149.00"),
        (day_of(13), "UPI/DR/408812345682/BLINKIT/ICIC/GROCERIES", "864.00", "", "95,285.00"),
        (day_of(14), "UPI/DR/408812345683/VIKRAM STORE/CNRB/PURCHASE", "530.00", "", "94,755.00"),
        (day_of(15), "UPI/DR/408812345684/ZERODHA BROKING/MUTUAL FUND", "10,000.00", "", "84,755.00"),
        (day_of(16), "UPI/CR/408812349001/ZOMATO REFUND/REFUND", "", "245.00", "85,000.00"),
    ]

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["HDFC Bank Limited - Savings Account Statement"])
    writer.writerow(["Account Number: XXXXXX4821"])
    writer.writerow([])
    writer.writerow(["Txn Date", "Narration", "Withdrawal Amt.", "Deposit Amt.", "Closing Balance"])
    for txn_date, narration, debit, credit, balance in rows:
        writer.writerow([txn_date.strftime("%d/%m/%Y"), narration, debit, credit, balance])

    return Response(
        content=output.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="paisa-sample-statement.csv"'},
    )


# ---------------------------------------------------------------------------
# Upload / preview
# ---------------------------------------------------------------------------

@router.post("/upload", response_model=ImportPreviewOut, status_code=status.HTTP_201_CREATED)
async def upload_statement(
    file: UploadFile = File(...),
    account_id: int = Form(...),
    password: str | None = Form(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ImportPreviewOut:
    account = _get_account(db, user.id, account_id)
    filename = Path(file.filename or "statement").name[:200]
    extension = file_extension(filename)
    if extension not in SUPPORTED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type. Upload a CSV, XLSX or PDF bank statement.",
        )

    data = await file.read(settings.max_upload_bytes + 1)
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail="The file is larger than the 10 MB upload limit.")
    if not data:
        raise HTTPException(status_code=400, detail="The uploaded file is empty.")

    try:
        result = parse_statement(data, filename, password=password or None)
    except StatementParseError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    pending = _build_pending_rows(db, user.id, account.id, result.rows)

    uploads_dir = settings.uploads_path
    uploads_dir.mkdir(parents=True, exist_ok=True)
    file_ref = f"{uuid4().hex}.{extension}"
    try:
        (uploads_dir / file_ref).write_bytes(data)
    except OSError:
        file_ref = None

    record = StatementImport(
        user_id=user.id,
        account_id=account.id,
        filename=filename,
        file_type=extension,
        file_ref=file_ref,
        bank_name=result.bank_name or account.bank_name,
        status="review",
        pending_rows=pending,
    )
    _summarise_rows(record, pending)
    db.add(record)
    db.commit()
    db.refresh(record)

    return import_preview_out(record, account, pending, parser=result.parser)


@router.get("", response_model=list[ImportOut])
def list_imports(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[ImportOut]:
    records = db.scalars(
        select(StatementImport)
        .where(StatementImport.user_id == user.id)
        .order_by(StatementImport.created_at.desc(), StatementImport.id.desc())
    ).all()
    accounts = {
        a.id: a
        for a in db.scalars(select(BankAccount).where(BankAccount.user_id == user.id)).all()
    }
    return [import_out(record, accounts.get(record.account_id)) for record in records]


@router.get("/{import_id}", response_model=ImportPreviewOut)
def get_import(
    import_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ImportPreviewOut:
    record = _get_import(db, user.id, import_id)
    account = db.get(BankAccount, record.account_id)
    return import_preview_out(record, account, record.pending_rows or [])


@router.post("/{import_id}/commit", response_model=ImportCommitOut)
def commit_import(
    import_id: int,
    payload: ImportCommitIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ImportCommitOut:
    record = _get_import(db, user.id, import_id)
    if record.status != "review":
        raise HTTPException(status_code=409, detail="This import has already been processed.")
    pending: list[dict] = record.pending_rows or []
    if not pending:
        raise HTTPException(status_code=400, detail="This import has no rows to confirm.")

    available_indexes = {row["row_index"] for row in pending}
    if payload.row_indexes is None:
        selected_indexes = {row["row_index"] for row in pending}
    else:
        selected_indexes = set(payload.row_indexes)
        if not selected_indexes:
            raise HTTPException(status_code=400, detail="Select at least one transaction to import.")
        if not selected_indexes.issubset(available_indexes):
            raise HTTPException(status_code=400, detail="Some selected rows are not part of this import.")

    overrides_by_row = {}
    for override in payload.overrides:
        if override.row_index not in available_indexes:
            raise HTTPException(status_code=400, detail="An override refers to an unknown row.")
        overrides_by_row[override.row_index] = override

    categories = categories_by_name(db, user.id)
    category_by_id = {c.id: c for c in categories.values()}
    existing_hashes = set(
        db.scalars(select(Transaction.dedupe_hash).where(Transaction.user_id == user.id)).all()
    )

    imported_count = 0
    skipped_count = 0
    debit_count = 0
    credit_count = 0
    total_debit = 0
    total_credit = 0

    for row in pending:
        index = row["row_index"]
        if index not in selected_indexes:
            continue
        override = overrides_by_row.get(index)

        original_category = category_by_id.get(row["category_id"])
        category = original_category
        if override is not None and override.category_id is not None:
            if override.category_id not in category_by_id:
                raise HTTPException(status_code=400, detail="An override has an invalid category.")
            category = category_by_id[override.category_id]
        if category is None:
            raise HTTPException(status_code=400, detail="A category in this import is no longer available.")

        merchant = row["merchant"]
        if override is not None and override.merchant:
            merchant = override.merchant.strip() or merchant

        direction = row["direction"]
        if original_category is not None and category.id != original_category.id:
            txn_type, is_excluded = transaction_type_for(category, direction)
        else:
            txn_type = row["transaction_type"]
            is_excluded = bool(row["is_excluded"])
        if override is not None and override.is_excluded is not None:
            is_excluded = override.is_excluded

        dedupe_hash = row["dedupe_hash"]
        if dedupe_hash in existing_hashes:
            skipped_count += 1
            continue

        amount = int(row["amount_paise"])
        txn = Transaction(
            user_id=user.id,
            account_id=record.account_id,
            import_id=record.id,
            date=date.fromisoformat(row["date"]),
            description_raw=row["description_raw"],
            description_clean=row["description_clean"],
            merchant=merchant,
            amount_paise=amount,
            direction=direction,
            transaction_type=txn_type,
            category_id=category.id,
            is_excluded=is_excluded,
            is_manual=False,
            dedupe_hash=dedupe_hash,
        )
        db.add(txn)
        existing_hashes.add(dedupe_hash)
        imported_count += 1
        if direction == "debit":
            debit_count += 1
            total_debit += amount
        else:
            credit_count += 1
            total_credit += amount

    record.status = "completed"
    record.pending_rows = []
    record.imported_count = imported_count
    record.skipped_count = skipped_count
    record.duplicate_count = skipped_count
    record.row_count = imported_count
    record.debit_count = debit_count
    record.credit_count = credit_count
    record.total_debit_paise = total_debit
    record.total_credit_paise = total_credit
    record.committed_at = utcnow()
    record.error_message = None
    db.commit()
    db.refresh(record)

    account = db.get(BankAccount, record.account_id)
    return ImportCommitOut(
        imported_count=imported_count,
        skipped_count=skipped_count,
        import_record=import_out(record, account),
    )


@router.post("/{import_id}/cancel", response_model=ImportOut)
def cancel_import(
    import_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ImportOut:
    record = _get_import(db, user.id, import_id)
    if record.status != "review":
        raise HTTPException(status_code=409, detail="Only imports awaiting review can be cancelled.")
    record.status = "cancelled"
    record.pending_rows = []
    record.committed_at = utcnow()
    db.commit()
    db.refresh(record)
    return import_out(record, db.get(BankAccount, record.account_id))
