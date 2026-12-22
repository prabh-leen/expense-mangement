"""Statement parsers for CSV, XLSX and PDF bank statements.

CSV and XLSX are handled with a flexible header mapper. PDFs first try table
extraction (most bank e-statement PDFs are laid out as tables) and fall back to
a best-effort text-line parser. Every parsed row is shown to the user for
confirmation before it is saved, which makes parsing failures visible instead
of silently corrupting spending totals.
"""

from __future__ import annotations

import csv
import io
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import PurePath

from dateutil import parser as dateutil_parser

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
SUPPORTED_EXTENSIONS = {"csv", "xlsx", "pdf"}


class StatementParseError(ValueError):
    """Raised when a statement cannot be parsed into transactions."""


@dataclass
class ParsedRow:
    date: date
    description: str
    amount_paise: int
    direction: str  # debit | credit


@dataclass
class ParseResult:
    rows: list[ParsedRow]
    bank_name: str | None
    parser: str


# ---------------------------------------------------------------------------
# Value parsing helpers
# ---------------------------------------------------------------------------

def _round_paise(value: Decimal) -> int:
    return int((value * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


_CURRENCY_PREFIX_RE = re.compile(r"^\s*(?:₹|rs\.?|inr)\s*", re.IGNORECASE)
_AMOUNT_SUFFIX_RE = re.compile(r"\s*(?:₹|rs\.?|inr|dr\.?|cr\.?)\s*$", re.IGNORECASE)


def parse_amount(value: object) -> int | None:
    """Parse a statement amount into signed paise. Returns None for blanks."""
    if value is None:
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float, Decimal)):
        try:
            dec = Decimal(str(value))
        except InvalidOperation:
            return None
        return _round_paise(dec)
    text = str(value).strip().replace("\u00a0", " ").replace(",", "")
    if not text or text in {"-", "--", "N/A", "NA", "NIL"}:
        return None
    if not re.search(r"\d", text):
        return None

    negative = False
    if text.startswith("(") and text.endswith(")"):
        negative = True
        text = text[1:-1].strip()

    # Strip currency prefixes/suffixes such as "Rs.", "INR" and Dr/Cr markers.
    for _ in range(2):
        text = _CURRENCY_PREFIX_RE.sub("", text)
        text = _AMOUNT_SUFFIX_RE.sub("", text)
    if text.startswith("-"):
        negative = True
        text = _CURRENCY_PREFIX_RE.sub("", text[1:].strip())
    if text.endswith("-"):
        negative = True
        text = text[:-1].strip()

    # Only digits and a single decimal point may remain.
    cleaned = re.sub(r"[^0-9.]", "", text)
    if cleaned in {"", "."} or cleaned.count(".") > 1:
        return None
    try:
        dec = Decimal(cleaned)
    except InvalidOperation:
        return None
    if negative:
        dec = -dec
    return _round_paise(dec)


def parse_date(value: object) -> date | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        # Unconverted Excel serial date.
        if 20000 <= float(value) <= 80000:
            parsed = datetime(1899, 12, 30) + timedelta(days=float(value))
            return parsed.date()
        return None
    text = str(value).strip()
    if not text or len(text) > 40 or not re.search(r"\d", text):
        return None
    # Reject pure numbers such as references that dateutil could otherwise force.
    if re.fullmatch(r"[\d.\s/-]+", text) and not re.search(r"[/-]", text):
        return None
    # ISO dates are unambiguous and must not be interpreted day-first.
    if re.fullmatch(r"\d{4}[/-]\d{1,2}[/-]\d{1,2}", text):
        try:
            parsed_iso = datetime.strptime(text.replace("/", "-"), "%Y-%m-%d").date()
        except ValueError:
            return None
        return parsed_iso if 1990 <= parsed_iso.year <= 2100 else None
    try:
        # Indian statements are day-first (01/12/2026 = 1 December 2026).
        parsed = dateutil_parser.parse(text, dayfirst=True, fuzzy=False)
    except (ValueError, OverflowError, TypeError, dateutil_parser.ParserError):
        return None
    if parsed.year < 1990 or parsed.year > 2100:
        return None
    return parsed.date()


def _cell(row: list, index: int | None) -> object:
    if index is None or index >= len(row):
        return None
    return row[index]


# ---------------------------------------------------------------------------
# Header detection
# ---------------------------------------------------------------------------

def _norm_header(value: object) -> str:
    return re.sub(r"[^a-z0-9]+", "", str(value or "").lower())


DATE_HEADERS = [
    "transactiondate", "txndate", "trandate", "dateoftransaction", "txnposteddate",
    "valuedate", "postingdate", "bookingdate", "date",
]
DESC_HEADERS = [
    "narration", "description", "particulars", "transactionremarks", "transactiondetails",
    "transactiondescription", "remarks", "details", "narrative", "memo", "payee",
]
DEBIT_HEADERS = [
    "debit", "withdrawal", "withdrawalamt", "withdrawalamount", "debitamount",
    "debitamt", "dramt", "paidout", "outflow", "amountdebited",
]
CREDIT_HEADERS = [
    "credit", "deposit", "depositamt", "depositamount", "creditamount",
    "creditamt", "cramt", "paidin", "inflow", "amountcredited",
]
AMOUNT_HEADERS = [
    "amount", "transactionamount", "txnamount", "amt", "amountinr", "amountrs",
]
TYPE_HEADERS = [
    "drcr", "crdr", "debitcredit", "transactiontype", "txntype", "type", "indicator",
]
IGNORE_DESC_RE = re.compile(r"opening balance|closing balance|brought forward|carried forward", re.I)


def _pick(headers: list[str], exact: list[str], contains: list[str] | None = None,
          exclude: list[str] | None = None) -> int | None:
    for key in exact:
        if key in headers:
            return headers.index(key)
    if contains:
        for index, header in enumerate(headers):
            if not header:
                continue
            if any(token in header for token in contains) and not any(
                token in header for token in (exclude or [])
            ):
                return index
    return None


def map_headers(headers: list[str]) -> dict[str, int | None]:
    return {
        "date": _pick(headers, DATE_HEADERS, ["txndate", "transactiondate", "trandate", "valuedate", "postingdate"]),
        "description": _pick(headers, DESC_HEADERS, ["narration", "description", "particular", "remark", "detail", "narrative", "memo"]),
        "debit": _pick(headers, DEBIT_HEADERS, ["debit", "withdrawal"], ["balance", "count"]),
        "credit": _pick(headers, CREDIT_HEADERS, ["credit", "deposit"], ["balance", "count", "card"]),
        "amount": _pick(headers, AMOUNT_HEADERS, ["amount"], ["debit", "credit", "withdraw", "deposit", "balance", "closing"]),
        "type": _pick(headers, TYPE_HEADERS, ["drcr", "crdr", "debitcredit", "transactiontype", "txntype"]),
    }


def _valid_mapping(mapping: dict[str, int | None]) -> bool:
    has_amount = mapping["debit"] is not None or mapping["credit"] is not None or mapping["amount"] is not None
    return mapping["date"] is not None and mapping["description"] is not None and has_amount


def _find_header(rows: list[list]) -> tuple[int, dict[str, int | None]] | None:
    for index, row in enumerate(rows[:60]):
        if not row:
            continue
        headers = [_norm_header(cell) for cell in row]
        mapping = map_headers(headers)
        if _valid_mapping(mapping):
            return index, mapping
    return None


def _looks_credit(text: str) -> bool:
    return bool(re.search(r"CREDIT|REFUND|REVERSAL|SALARY|RECEIVED|DEPOSIT|CASHBACK|INTEREST", text, re.I))


def _type_direction(value: object) -> str | None:
    text = _norm_header(value)
    if text in {"c", "cr", "credit", "deposit", "in", "inflow", "received"}:
        return "credit"
    if text in {"d", "dr", "debit", "withdrawal", "out", "outflow", "paid"}:
        return "debit"
    if "credit" in text and "card" not in text:
        return "credit"
    if "debit" in text or "withdraw" in text:
        return "debit"
    return None


def _parse_grid(rows: list[list]) -> list[ParsedRow]:
    header = _find_header(rows)
    if header is None:
        return []
    header_index, mapping = header
    parsed: list[ParsedRow] = []

    for raw_row in rows[header_index + 1:]:
        if raw_row is None:
            continue
        row = list(raw_row)
        if not any(cell not in (None, "") for cell in row):
            continue

        txn_date = parse_date(_cell(row, mapping["date"]))
        if txn_date is None:
            continue
        description = _cell(row, mapping["description"])
        description_text = re.sub(r"\s+", " ", str(description or "").replace("\u00a0", " ")).strip()
        if not description_text or IGNORE_DESC_RE.search(description_text):
            continue

        direction: str | None = None
        amount: int | None = None

        debit_value = parse_amount(_cell(row, mapping["debit"])) if mapping["debit"] is not None else None
        credit_value = parse_amount(_cell(row, mapping["credit"])) if mapping["credit"] is not None else None

        if debit_value not in (None, 0):
            amount = abs(debit_value)
            direction = "debit"
        elif credit_value not in (None, 0):
            amount = abs(credit_value)
            direction = "credit"
        else:
            raw_amount = parse_amount(_cell(row, mapping["amount"])) if mapping["amount"] is not None else None
            if raw_amount in (None, 0):
                continue
            amount = abs(raw_amount)
            if raw_amount < 0:
                direction = "debit"
            elif mapping["type"] is not None:
                direction = _type_direction(_cell(row, mapping["type"])) or (
                    "credit" if _looks_credit(description_text) else "debit"
                )
            else:
                direction = "credit" if _looks_credit(description_text) else "debit"

        if amount is None or amount <= 0 or direction is None:
            continue
        parsed.append(
            ParsedRow(date=txn_date, description=description_text, amount_paise=amount, direction=direction)
        )
    return parsed


# ---------------------------------------------------------------------------
# CSV / XLSX
# ---------------------------------------------------------------------------

def _parse_csv(data: bytes) -> list[ParsedRow]:
    text: str | None = None
    for encoding in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            text = data.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    if not text or not text.strip():
        raise StatementParseError("The CSV file is empty.")

    sample = text[:8192]
    delimiter = ","
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
        delimiter = dialect.delimiter
    except csv.Error:
        # Preamble lines without delimiters confuse the sniffer; choose the most
        # frequent candidate delimiter in the sample instead.
        counts = {candidate: sample.count(candidate) for candidate in [",", ";", "\t", "|"]}
        delimiter = max(counts, key=counts.__getitem__)

    rows = [list(row) for row in csv.reader(io.StringIO(text), delimiter=delimiter)]
    parsed = _parse_grid(rows)
    if not parsed:
        raise StatementParseError(
            "Could not find transaction rows. The CSV needs a header row with a date, "
            "a description/narration, and an amount or debit/credit columns."
        )
    return parsed


def _parse_xlsx(data: bytes) -> list[ParsedRow]:
    try:
        import openpyxl
    except ImportError as exc:  # pragma: no cover - dependency is declared
        raise StatementParseError("Excel support is not installed.") from exc
    try:
        workbook = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as exc:
        raise StatementParseError("Could not open the Excel file. Is it a valid .xlsx file?") from exc

    try:
        for sheet in workbook.worksheets:
            rows = [list(row) for row in sheet.iter_rows(values_only=True)]
            parsed = _parse_grid(rows)
            if parsed:
                return parsed
    finally:
        workbook.close()
    raise StatementParseError(
        "Could not find transaction rows in the workbook. Make sure the first sheet has "
        "a header row with date, description and amount/debit/credit columns."
    )


# ---------------------------------------------------------------------------
# PDF
# ---------------------------------------------------------------------------

_DATE_PREFIX = (
    r"(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}"
    r"|\d{1,2}[\s-][A-Za-z]{3,9}[,\s-]+\d{2,4}"
    r"|\d{4}-\d{2}-\d{2})"
)
_LINE_START_RE = re.compile(rf"^\s*({_DATE_PREFIX})\s+(.+)$")
_PDF_AMOUNT_RE = re.compile(
    r"(?<![\w.])(?:₹|Rs\.?|INR)?\s?(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})|\d+\.\d{2})(?![\w])"
)
_DRCR_END_RE = re.compile(r"\s+(DR|CR|DR\.|CR\.)\s*$", re.I)
_DRCR_ANY_RE = re.compile(r"(?<![A-Za-z])(DR|CR)\.?(?![A-Za-z])", re.I)


def detect_bank(text: str) -> str | None:
    upper = text.upper()
    banks = [
        ("HDFC", "HDFC Bank"),
        ("ICICI", "ICICI Bank"),
        ("STATE BANK OF INDIA", "State Bank of India"),
        ("SBI", "State Bank of India"),
        ("AXIS BANK", "Axis Bank"),
        ("KOTAK", "Kotak Mahindra Bank"),
        ("YES BANK", "Yes Bank"),
        ("IDFC", "IDFC FIRST Bank"),
        ("PUNJAB NATIONAL BANK", "Punjab National Bank"),
        ("BANK OF BARODA", "Bank of Baroda"),
    ]
    for needle, name in banks:
        if re.search(rf"\b{re.escape(needle)}\b", upper):
            return name
    return None


def _parse_pdf_text_lines(text: str) -> list[ParsedRow]:
    parsed: list[ParsedRow] = []
    for line in text.splitlines():
        line = re.sub(r"\s+", " ", line.replace("\u00a0", " ")).strip()
        if not line:
            continue
        match = _LINE_START_RE.match(line)
        if not match:
            continue
        txn_date = parse_date(match.group(1))
        rest = match.group(2).strip()
        if txn_date is None or not rest:
            continue

        amount_matches = list(_PDF_AMOUNT_RE.finditer(rest))
        if not amount_matches:
            continue

        # Choose the amount token. With a closing balance, the last token is the
        # balance and the one before it is the transaction amount.
        chosen = amount_matches[-1]
        if len(amount_matches) >= 2:
            candidate = amount_matches[-2]
            try:
                value = Decimal(candidate.group(1).replace(",", ""))
            except InvalidOperation:
                value = Decimal("0")
            if value == 0 and len(amount_matches) >= 3:
                candidate = amount_matches[-3]
            chosen = candidate

        amount = parse_amount(chosen.group(1))
        if amount is None or amount <= 0:
            continue

        # The description ends where the trailing numeric block starts.
        if len(amount_matches) >= 2:
            cut = min(chosen.start(), amount_matches[-2].start())
        else:
            cut = chosen.start()
        description = rest[:cut].strip(" -|")
        description = _DRCR_ANY_RE.sub(" ", description)
        description = re.sub(r"\s+", " ", description).strip(" -|")
        if not description:
            continue

        drcr_at_end = _DRCR_END_RE.search(rest)
        marker = _DRCR_ANY_RE.search(rest[max(0, chosen.start() - 5): chosen.end() + 5])
        if drcr_at_end:
            direction = "credit" if drcr_at_end.group(1).upper().startswith("C") else "debit"
        elif marker:
            direction = "credit" if marker.group(1).upper() == "CR" else "debit"
        else:
            direction = "credit" if _looks_credit(description) else "debit"

        parsed.append(
            ParsedRow(date=txn_date, description=description, amount_paise=amount, direction=direction)
        )
    return parsed


def _parse_pdf(data: bytes, filename: str, password: str | None) -> tuple[list[ParsedRow], str | None, str]:
    try:
        import pdfplumber
    except ImportError as exc:  # pragma: no cover - dependency is declared
        raise StatementParseError("PDF support is not installed.") from exc

    try:
        pdf = pdfplumber.open(io.BytesIO(data), password=password or None)
    except Exception as exc:
        message = str(exc).lower()
        if "password" in message or "decrypt" in message or "encrypted" in message:
            raise StatementParseError(
                "This PDF is password protected. Enter the statement password and try again."
            ) from exc
        raise StatementParseError("Could not open the PDF. Is the file valid and not corrupted?") from exc

    try:
        full_text_parts: list[str] = []
        table_rows: list[ParsedRow] = []
        for page in pdf.pages:
            page_text = page.extract_text() or ""
            full_text_parts.append(page_text)
            try:
                tables = page.extract_tables() or []
            except Exception:
                tables = []
            for table in tables:
                if not table:
                    continue
                cleaned_table = [[("" if cell is None else cell) for cell in row] for row in table]
                table_rows.extend(_parse_grid(cleaned_table))

        full_text = "\n".join(full_text_parts)
        bank = detect_bank(full_text) or detect_bank(PurePath(filename).stem.replace("_", " "))
        if table_rows:
            return table_rows, bank, "pdf-table"

        text_rows = _parse_pdf_text_lines(full_text)
        if text_rows:
            return text_rows, bank, "pdf-text"
    finally:
        pdf.close()

    raise StatementParseError(
        "Could not extract transactions from this PDF. Scanned/image PDFs need OCR (not supported yet). "
        "Try exporting a CSV or Excel statement from your bank instead."
    )


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def file_extension(filename: str) -> str:
    return PurePath(filename or "").suffix.lower().lstrip(".")


def parse_statement(data: bytes, filename: str, password: str | None = None) -> ParseResult:
    if not data:
        raise StatementParseError("The uploaded file is empty.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise StatementParseError("The file is larger than the 10 MB upload limit.")
    extension = file_extension(filename)
    if extension not in SUPPORTED_EXTENSIONS:
        raise StatementParseError("Unsupported file type. Upload a CSV, XLSX or PDF bank statement.")

    if extension == "csv":
        rows = _parse_csv(data)
        bank = None
        parser = "csv"
    elif extension == "xlsx":
        rows = _parse_xlsx(data)
        bank = None
        parser = "xlsx"
    else:
        rows, bank, parser = _parse_pdf(data, filename, password)

    if not rows:
        raise StatementParseError("No transactions were found in this statement.")
    return ParseResult(rows=rows, bank_name=bank, parser=parser)
