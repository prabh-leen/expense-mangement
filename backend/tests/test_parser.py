import io
from datetime import date, datetime
from pathlib import Path

import pytest
from openpyxl import Workbook

from app.services.parser import (
    StatementParseError,
    _parse_pdf_text_lines,
    detect_bank,
    parse_amount,
    parse_date,
    parse_statement,
)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("1,25,000.00", 12_500_000),
        ("₹ 1,234.50", 123_450),
        ("Rs. 450", 45_000),
        ("(500.00)", -50_000),
        ("450.00-", -45_000),
        ("-250.25", -25_025),
        ("500.00 Dr", 50_000),
        ("500.00 Cr", 50_000),
        ("", None),
        ("-", None),
        (None, None),
        ("abc", None),
        (1234.56, 123_456),
    ],
)
def test_parse_amount(raw, expected):
    assert parse_amount(raw) == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("01/12/2026", date(2026, 12, 1)),  # day-first for Indian statements
        ("12/01/2026", date(2026, 1, 12)),
        ("01-12-2026", date(2026, 12, 1)),
        ("1 Dec 2026", date(2026, 12, 1)),
        ("01-Dec-26", date(2026, 12, 1)),
        ("2026-12-01", date(2026, 12, 1)),
        (datetime(2026, 12, 1, 10, 30), date(2026, 12, 1)),
        ("not a date", None),
        ("", None),
        ("46251", None),
    ],
)
def test_parse_date(raw, expected):
    assert parse_date(raw) == expected


def test_csv_with_signed_amount_and_type_column():
    content = (
        "Date,Description,Amount,Type\n"
        "01/04/2025,UPI/DR/1/ZEPTO,-450.00,\n"
        "02/04/2025,NEFT CR ACME SALARY,5000.00,CR\n"
        "03/04/2025,POS ZOMATO LTD,275.50,DR\n"
    ).encode()
    result = parse_statement(content, "statement.csv")
    assert result.parser == "csv"
    assert [(r.date, r.amount_paise, r.direction) for r in result.rows] == [
        (date(2025, 4, 1), 45_000, "debit"),
        (date(2025, 4, 2), 500_000, "credit"),
        (date(2025, 4, 3), 27_550, "debit"),
    ]
    assert result.rows[0].description == "UPI/DR/1/ZEPTO"


def test_semicolon_csv_with_preamble_and_value_date_header():
    content = (
        "Bank Statement\n"
        "Value Date;Particulars;Debit;Credit\n"
        "01-Apr-2025;UPI/DR/1/SWIGGY/ICIC;350.00;\n"
        "02-Apr-2025;UPI/CR/2/REFUND;;120.00\n"
        "Opening Balance;;;\n"
    ).encode()
    result = parse_statement(content, "statement.csv")
    assert len(result.rows) == 2
    assert result.rows[0].direction == "debit"
    assert result.rows[0].amount_paise == 35_000
    assert result.rows[1].direction == "credit"
    assert result.rows[1].amount_paise == 12_000
    assert result.rows[1].date == date(2025, 4, 2)


def test_xlsx_statement():
    workbook = Workbook()
    sheet = workbook.active
    sheet.append(["Txn Date", "Narration", "Withdrawal Amt.", "Deposit Amt.", "Closing Balance"])
    sheet.append([datetime(2025, 5, 2), "UPI/DR/1/ZEPTO MARKETPLACE/YESB", "1,200.00", "", "8,800.00"])
    sheet.append([date(2025, 5, 3), "UPI/CR/2/SALARY", "", 50_000, "58,800.00"])
    buffer = io.BytesIO()
    workbook.save(buffer)

    result = parse_statement(buffer.getvalue(), "statement.xlsx")
    assert result.parser == "xlsx"
    assert len(result.rows) == 2
    assert result.rows[0].date == date(2025, 5, 2)
    assert result.rows[0].amount_paise == 120_000
    assert result.rows[0].direction == "debit"
    assert result.rows[1].direction == "credit"
    assert result.rows[1].amount_paise == 5_000_000


def test_pdf_text_line_fallback():
    text = """HDFC Bank Limited - Savings Account Statement
01/12/2026 UPI-ZEPTO MARKETPLACE 123456 450.00 Dr 9,550.00
02/12/2026 NEFT CR ACME TECHNOLOGIES SALARY 1,25,000.00 Cr 1,34,550.00
03/12/2026 POS 46151234 ZOMATO LTD 742.50 1,33,807.50
04/12/2026 UPI/DR/999/SWIGGY/ICIC/ORDER 350.00 Dr 1,33,457.50
Statement Summary
"""
    rows = _parse_pdf_text_lines(text)
    assert len(rows) == 4
    assert [(r.date, r.amount_paise, r.direction) for r in rows] == [
        (date(2026, 12, 1), 45_000, "debit"),
        (date(2026, 12, 2), 12_500_000, "credit"),
        (date(2026, 12, 3), 74_250, "debit"),
        (date(2026, 12, 4), 35_000, "debit"),
    ]
    assert rows[0].description == "UPI-ZEPTO MARKETPLACE 123456"
    assert "SWIGGY" in rows[3].description


def test_bank_detection():
    assert detect_bank("HDFC BANK LIMITED statement") == "HDFC Bank"
    assert detect_bank("State Bank of India") == "State Bank of India"
    assert detect_bank("ICICI Bank Ltd") == "ICICI Bank"
    assert detect_bank("Some random text") is None


FIXTURES = Path(__file__).parent / "fixtures"


def test_pdf_table_statement():
    result = parse_statement((FIXTURES / "sample_statement.pdf").read_bytes(), "kotak_statement.pdf")
    assert result.parser == "pdf-table"
    assert result.bank_name == "Kotak Mahindra Bank"
    assert len(result.rows) == 7
    assert [(r.date, r.amount_paise, r.direction) for r in result.rows] == [
        (date(2026, 12, 1), 12_500_000, "credit"),
        (date(2026, 12, 2), 124_800, "debit"),
        (date(2026, 12, 3), 74_200, "debit"),
        (date(2026, 12, 4), 31_800, "debit"),
        (date(2026, 12, 5), 950_000, "debit"),
        (date(2026, 12, 6), 53_000, "debit"),
        (date(2026, 12, 7), 24_500, "credit"),
    ]
    assert result.rows[1].description == "UPI/DR/408812345672/ZEPTO MARKETPLACE/YESB/PAYMENT"
    assert result.rows[3].description == "UPI/DR/408812345675/UBER INDIA/UTIB/RIDE"


def test_password_protected_pdf_statement():
    data = (FIXTURES / "locked_statement.pdf").read_bytes()
    with pytest.raises(StatementParseError, match="password protected"):
        parse_statement(data, "locked_statement.pdf")
    with pytest.raises(StatementParseError, match="password protected"):
        parse_statement(data, "locked_statement.pdf", password="wrong")

    result = parse_statement(data, "locked_statement.pdf", password="paisa123")
    assert result.parser == "pdf-table"
    assert result.bank_name == "Kotak Mahindra Bank"
    assert len(result.rows) == 7
    assert result.rows[0].amount_paise == 12_500_000
    assert result.rows[0].direction == "credit"


def test_parse_statement_errors():
    with pytest.raises(StatementParseError, match="Unsupported file type"):
        parse_statement(b"data", "statement.txt")
    with pytest.raises(StatementParseError, match="empty"):
        parse_statement(b"", "statement.csv")
    with pytest.raises(StatementParseError, match="transaction rows"):
        parse_statement(b"foo,bar\n1,2\n", "statement.csv")
    with pytest.raises(StatementParseError, match="Could not open the PDF"):
        parse_statement(b"this is not a real pdf", "statement.pdf")
