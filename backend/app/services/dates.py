from __future__ import annotations

from datetime import date


def parse_month(month: str) -> tuple[int, int]:
    """Parse YYYY-MM into (year, month). Raises ValueError on invalid input."""
    if not isinstance(month, str) or len(month) != 7 or month[4] != "-":
        raise ValueError("Month must be in YYYY-MM format")
    year_text, month_text = month.split("-")
    if not (year_text.isdigit() and month_text.isdigit()):
        raise ValueError("Month must be in YYYY-MM format")
    year, month_number = int(year_text), int(month_text)
    if not 2000 <= year <= 2100 or not 1 <= month_number <= 12:
        raise ValueError("Month is out of range")
    return year, month_number


def month_bounds(month: str) -> tuple[date, date, date]:
    """Return (month_start, next_month_start, month_end) for a YYYY-MM string."""
    year, month_number = parse_month(month)
    start = date(year, month_number, 1)
    if month_number == 12:
        next_start = date(year + 1, 1, 1)
    else:
        next_start = date(year, month_number + 1, 1)
    end = date.fromordinal(next_start.toordinal() - 1)
    return start, next_start, end


def month_key(value: date) -> str:
    return f"{value.year:04d}-{value.month:02d}"


def shift_month(month: str, delta: int) -> str:
    year, month_number = parse_month(month)
    index = year * 12 + (month_number - 1) + delta
    return f"{index // 12:04d}-{index % 12 + 1:02d}"
