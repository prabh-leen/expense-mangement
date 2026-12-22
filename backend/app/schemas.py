from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


# ---------------------------------------------------------------------------
# Auth / users
# ---------------------------------------------------------------------------

class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if len(cleaned) < 2:
            raise ValueError("Please enter your name")
        return cleaned


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    email: str
    created_at: datetime


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# ---------------------------------------------------------------------------
# Categories / accounts
# ---------------------------------------------------------------------------

class CategoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    kind: str
    color: str


class AccountCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    bank_name: str = Field(min_length=2, max_length=120)
    account_last4: str | None = Field(default=None, max_length=4)

    @field_validator("name", "bank_name")
    @classmethod
    def strip_text(cls, value: str) -> str:
        return " ".join(value.split())

    @field_validator("account_last4")
    @classmethod
    def validate_last4(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        value = value.strip()
        if not (value.isdigit() and len(value) == 4):
            raise ValueError("Last 4 digits must be exactly 4 numbers")
        return value


class AccountOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    bank_name: str
    account_last4: str | None
    created_at: datetime


# ---------------------------------------------------------------------------
# Transactions
# ---------------------------------------------------------------------------

class TransactionSplitInfo(BaseModel):
    id: int
    total_paise: int
    my_share_paise: int
    others_total_paise: int


class TransactionOut(BaseModel):
    id: int
    date: date
    description_raw: str
    description_clean: str
    merchant: str
    amount_paise: int
    direction: str
    transaction_type: str
    category: CategoryOut
    is_excluded: bool
    is_manual: bool
    account_id: int
    account_name: str
    split: TransactionSplitInfo | None = None
    created_at: datetime


class TransactionUpdate(BaseModel):
    category_id: int | None = None
    merchant: str | None = Field(default=None, max_length=160)
    is_excluded: bool | None = None
    remember: bool = False

    @field_validator("merchant")
    @classmethod
    def clean_merchant(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = " ".join(value.split())
        if not cleaned:
            raise ValueError("Merchant name cannot be empty")
        return cleaned


class TransactionCreate(BaseModel):
    account_id: int | None = None
    date: date
    description: str = Field(min_length=2, max_length=500)
    merchant: str | None = Field(default=None, max_length=160)
    amount_paise: int = Field(gt=0, le=10**14)
    direction: Literal["debit", "credit"]
    category_id: int
    is_excluded: bool | None = None

    @field_validator("description")
    @classmethod
    def clean_description(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if len(cleaned) < 2:
            raise ValueError("Description is too short")
        return cleaned


class TransactionListOut(BaseModel):
    items: list[TransactionOut]
    total: int
    limit: int
    offset: int
    months: list[str]


# ---------------------------------------------------------------------------
# Imports
# ---------------------------------------------------------------------------

class ImportRowOut(BaseModel):
    row_index: int
    date: date
    description_raw: str
    description_clean: str
    merchant: str
    amount_paise: int
    direction: str
    category_id: int
    category_name: str
    category_color: str
    transaction_type: str
    is_excluded: bool
    duplicate: bool


class ImportOut(BaseModel):
    id: int
    account_id: int
    account_name: str
    filename: str
    file_type: str
    bank_name: str | None
    status: str
    row_count: int
    debit_count: int
    credit_count: int
    imported_count: int
    skipped_count: int
    duplicate_count: int
    total_debit_paise: int
    total_credit_paise: int
    error_message: str | None
    created_at: datetime
    committed_at: datetime | None


class ImportPreviewOut(ImportOut):
    rows: list[ImportRowOut] = Field(default_factory=list)
    parser: str | None = None


class ImportRowOverride(BaseModel):
    row_index: int = Field(ge=0)
    category_id: int | None = None
    merchant: str | None = Field(default=None, max_length=160)
    is_excluded: bool | None = None

    @field_validator("merchant")
    @classmethod
    def clean_merchant(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = " ".join(value.split())
        if not cleaned:
            raise ValueError("Merchant name cannot be empty")
        return cleaned


class ImportCommitIn(BaseModel):
    row_indexes: list[int] | None = None
    overrides: list[ImportRowOverride] = Field(default_factory=list)


class ImportCommitOut(BaseModel):
    imported_count: int
    skipped_count: int
    import_record: ImportOut


# ---------------------------------------------------------------------------
# Splits and settlements
# ---------------------------------------------------------------------------

class SplitShareIn(BaseModel):
    member_name: str = Field(min_length=1, max_length=80)
    share_paise: int = Field(gt=0, le=10**14)

    @field_validator("member_name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if not cleaned:
            raise ValueError("Member name is required")
        return cleaned


class SplitCreate(BaseModel):
    transaction_id: int
    note: str = Field(default="", max_length=200)
    shares: list[SplitShareIn] = Field(min_length=1, max_length=20)


class SplitUpdate(BaseModel):
    note: str | None = Field(default=None, max_length=200)
    shares: list[SplitShareIn] | None = Field(default=None, min_length=1, max_length=20)


class SplitShareOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    member_name: str
    is_me: bool
    share_paise: int


class SplitOut(BaseModel):
    id: int
    transaction_id: int
    transaction_date: date
    merchant: str
    description: str
    category_name: str
    category_color: str
    total_paise: int
    note: str
    shares: list[SplitShareOut]
    my_share_paise: int
    others_total_paise: int
    created_at: datetime


class SettlementCreate(BaseModel):
    person_name: str = Field(min_length=1, max_length=80)
    amount_paise: int = Field(gt=0, le=10**14)
    date: date
    note: str = Field(default="", max_length=200)

    @field_validator("person_name")
    @classmethod
    def clean_person(cls, value: str) -> str:
        return " ".join(value.split())


class SettlementOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    person_name: str
    amount_paise: int
    date: date
    note: str
    created_at: datetime


class PersonBalance(BaseModel):
    person_name: str
    owed_paise: int
    settled_paise: int
    balance_paise: int


class BalancesOut(BaseModel):
    total_outstanding_paise: int
    total_split_paise: int
    total_my_share_paise: int
    total_others_share_paise: int
    total_settled_paise: int
    people: list[PersonBalance]
    settlements: list[SettlementOut]


# ---------------------------------------------------------------------------
# Dashboard
# ---------------------------------------------------------------------------

class MonthTotals(BaseModel):
    total_spent_paise: int
    total_income_paise: int
    net_paise: int
    transaction_count: int
    split_recovered_paise: int


class PreviousMonthTotals(BaseModel):
    month: str
    total_spent_paise: int
    total_income_paise: int
    net_paise: int


class CategorySpend(BaseModel):
    category_id: int
    name: str
    color: str
    amount_paise: int
    percentage: float
    transaction_count: int


class MerchantSpend(BaseModel):
    merchant: str
    category_name: str
    category_color: str
    amount_paise: int
    transaction_count: int
    percentage: float


class DailySpend(BaseModel):
    date: date
    amount_paise: int


class DashboardOut(BaseModel):
    month: str
    current_month: str
    months: list[str]
    summary: MonthTotals
    previous: PreviousMonthTotals
    categories: list[CategorySpend]
    merchants: list[MerchantSpend]
    daily: list[DailySpend]
    recent_transactions: list[TransactionOut]
    uncategorised_count: int
    owed_to_you_paise: int
