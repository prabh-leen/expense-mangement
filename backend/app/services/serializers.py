from __future__ import annotations

from app.models import BankAccount, Split, StatementImport, Transaction
from app.schemas import (
    CategoryOut,
    ImportOut,
    ImportPreviewOut,
    ImportRowOut,
    SplitOut,
    SplitShareOut,
    TransactionOut,
    TransactionSplitInfo,
)


def transaction_out(txn: Transaction) -> TransactionOut:
    split_info: TransactionSplitInfo | None = None
    if txn.split is not None:
        split = txn.split
        my_share = sum(s.share_paise for s in split.shares if s.is_me)
        split_info = TransactionSplitInfo(
            id=split.id,
            total_paise=split.total_paise,
            my_share_paise=my_share,
            others_total_paise=split.total_paise - my_share,
        )
    return TransactionOut(
        id=txn.id,
        date=txn.date,
        description_raw=txn.description_raw,
        description_clean=txn.description_clean,
        merchant=txn.merchant,
        amount_paise=txn.amount_paise,
        direction=txn.direction,
        transaction_type=txn.transaction_type,
        category=CategoryOut.model_validate(txn.category),
        is_excluded=txn.is_excluded,
        is_manual=txn.is_manual,
        account_id=txn.account_id,
        account_name=txn.account.name if txn.account else "",
        split=split_info,
        created_at=txn.created_at,
    )


def split_out(split: Split) -> SplitOut:
    txn = split.transaction
    my_share = sum(s.share_paise for s in split.shares if s.is_me)
    return SplitOut(
        id=split.id,
        transaction_id=split.transaction_id,
        transaction_date=txn.date,
        merchant=txn.merchant,
        description=txn.description_clean,
        category_name=txn.category.name,
        category_color=txn.category.color,
        total_paise=split.total_paise,
        note=split.note,
        shares=[SplitShareOut.model_validate(s) for s in split.shares],
        my_share_paise=my_share,
        others_total_paise=split.total_paise - my_share,
        created_at=split.created_at,
    )


def import_out(record: StatementImport, account: BankAccount | None = None) -> ImportOut:
    return ImportOut(
        id=record.id,
        account_id=record.account_id,
        account_name=account.name if account is not None else "",
        filename=record.filename,
        file_type=record.file_type,
        bank_name=record.bank_name,
        status=record.status,
        row_count=record.row_count,
        debit_count=record.debit_count,
        credit_count=record.credit_count,
        imported_count=record.imported_count,
        skipped_count=record.skipped_count,
        duplicate_count=record.duplicate_count,
        total_debit_paise=record.total_debit_paise,
        total_credit_paise=record.total_credit_paise,
        error_message=record.error_message,
        created_at=record.created_at,
        committed_at=record.committed_at,
    )


def import_preview_out(
    record: StatementImport,
    account: BankAccount | None,
    rows: list[dict] | None,
    parser: str | None = None,
) -> ImportPreviewOut:
    base = import_out(record, account)
    public_rows = []
    for row in rows or []:
        public_rows.append(
            ImportRowOut(
                row_index=row["row_index"],
                date=row["date"],
                description_raw=row["description_raw"],
                description_clean=row["description_clean"],
                merchant=row["merchant"],
                amount_paise=row["amount_paise"],
                direction=row["direction"],
                category_id=row["category_id"],
                category_name=row["category_name"],
                category_color=row["category_color"],
                transaction_type=row["transaction_type"],
                is_excluded=row["is_excluded"],
                duplicate=row.get("duplicate", False),
            )
        )
    return ImportPreviewOut(
        **base.model_dump(),
        rows=public_rows,
        parser=parser,
    )
