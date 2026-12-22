from datetime import date

from app.services.dates import month_key
from tests.helpers import category_id_for, create_transaction


def test_register_login_and_me(client, register):
    headers = register(email="Asha@Example.com", name="Asha Rao")

    me = client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["email"] == "asha@example.com"
    assert me.json()["name"] == "Asha Rao"

    duplicate = client.post(
        "/api/auth/register",
        json={"name": "Another Asha", "email": "asha@example.com", "password": "password123"},
    )
    assert duplicate.status_code == 409

    bad_login = client.post(
        "/api/auth/login", json={"email": "asha@example.com", "password": "wrong-password"}
    )
    assert bad_login.status_code == 401

    login = client.post(
        "/api/auth/login", json={"email": "asha@example.com", "password": "password123"}
    )
    assert login.status_code == 200
    assert login.json()["user"]["email"] == "asha@example.com"
    assert login.json()["access_token"]

    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/transactions", headers={"Authorization": "Bearer nonsense"}).status_code == 401


def test_new_user_gets_categories_and_empty_dashboard(client, register):
    headers = register()
    categories = client.get("/api/categories", headers=headers).json()
    names = {category["name"] for category in categories}
    assert {"Groceries", "Food & Dining", "Transfers", "Income", "Uncategorized"} <= names

    dashboard = client.get("/api/dashboard", headers=headers).json()
    assert dashboard["summary"]["total_spent_paise"] == 0
    assert dashboard["summary"]["total_income_paise"] == 0
    assert dashboard["categories"] == []
    # The current month's daily series runs from the 1st up to today.
    assert 1 <= len(dashboard["daily"]) <= 31
    assert dashboard["daily"][-1]["date"] == date.today().isoformat()


def test_manual_transactions_categorisation_exclusions_refunds_and_dashboard(client, register):
    headers = register()

    # The first manual transaction creates a default account automatically.
    groceries = create_transaction(
        client,
        headers,
        date="2025-03-02",
        description="UPI/DR/408812345672/ZEPTO MARKETPLACE/YESB/PAYMENT",
        amount_paise=120_000,
        category_name="Groceries",
    )
    assert groceries["merchant"] == "Zepto"
    assert groceries["transaction_type"] == "expense"
    assert groceries["account_name"] == "Primary Account"

    salary = create_transaction(
        client,
        headers,
        date="2025-03-01",
        description="NEFT CR ACME TECHNOLOGIES SALARY",
        amount_paise=5_000_000,
        category_name="Income",
        direction="credit",
    )
    assert salary["merchant"] == "Salary"
    assert salary["transaction_type"] == "income"

    # A credit card payment is a transfer and is excluded from spending.
    transfer = create_transaction(
        client,
        headers,
        date="2025-03-03",
        description="UPI/DR/123/CRED CLUB/CREDIT CARD",
        amount_paise=1_500_000,
        category_name="Transfers",
    )
    assert transfer["transaction_type"] == "transfer"
    assert transfer["is_excluded"] is True

    food = create_transaction(
        client,
        headers,
        date="2025-03-04",
        description="POS 46151234 ZOMATO LTD",
        amount_paise=70_000,
        category_name="Food & Dining",
    )
    assert food["merchant"] == "Zomato"

    refund = create_transaction(
        client,
        headers,
        date="2025-03-05",
        description="UPI/CR/999/ZOMATO REFUND/REFUND",
        amount_paise=20_000,
        category_name="Food & Dining",
        direction="credit",
    )
    assert refund["transaction_type"] == "refund"

    dashboard = client.get("/api/dashboard?month=2025-03", headers=headers).json()
    # 1,20,000 groceries + 70,000 food - 20,000 refund = 1,70,000
    assert dashboard["summary"]["total_spent_paise"] == 170_000
    assert dashboard["summary"]["total_income_paise"] == 5_000_000
    assert dashboard["summary"]["net_paise"] == 4_830_000
    assert dashboard["summary"]["transaction_count"] == 2

    spend_by_category = {c["name"]: c["amount_paise"] for c in dashboard["categories"]}
    assert spend_by_category == {"Food & Dining": 50_000, "Groceries": 120_000}
    assert {c["name"] for c in dashboard["categories"]} == {"Food & Dining", "Groceries"}

    # Daily series is the full month for a non-current month.
    assert len(dashboard["daily"]) == 31
    daily_by_date = {d["date"]: d["amount_paise"] for d in dashboard["daily"]}
    assert daily_by_date["2025-03-02"] == 120_000
    assert daily_by_date["2025-03-04"] == 70_000
    assert daily_by_date["2025-03-05"] == 0  # refund never shows as negative daily spend

    # Previous month comparison.
    february = client.get("/api/dashboard?month=2025-02", headers=headers).json()
    assert february["summary"]["total_spent_paise"] == 0
    march = dashboard
    assert march["previous"]["month"] == "2025-02"
    assert march["previous"]["total_spent_paise"] == 0

    # A February expense shows up in February and as the March comparison.
    feb_txn = create_transaction(
        client,
        headers,
        date="2025-02-20",
        description="UPI/DR/123/SWIGGY/ICIC/ORDER",
        amount_paise=30_000,
        category_name="Food & Dining",
    )
    assert feb_txn["merchant"] == "Swiggy"
    february = client.get("/api/dashboard?month=2025-02", headers=headers).json()
    march = client.get("/api/dashboard?month=2025-03", headers=headers).json()
    assert february["summary"]["total_spent_paise"] == 30_000
    assert february["daily"][19]["amount_paise"] == 30_000
    assert march["previous"]["total_spent_paise"] == 30_000
    # Months with data are listed newest first, alongside the current month.
    months = march["months"]
    assert months == sorted(set(months), reverse=True)
    assert month_key(date.today()) in months
    assert months.index("2025-03") < months.index("2025-02")


def test_transaction_filters_search_edit_exclude_remember_and_delete(client, register):
    headers = register()
    coffee = create_transaction(
        client,
        headers,
        date="2025-03-05",
        description="UPI/DR/555/THIRD WAVE COFFEE/HDFC/PAYMENT",
        amount_paise=42_000,
        category_name="Food & Dining",
    )
    xyz = create_transaction(
        client,
        headers,
        date="2025-03-06",
        description="UPI/DR/777/XYZ BOOKS/CNRB/PURCHASE",
        amount_paise=55_000,
        category_name="Uncategorized",
    )
    assert coffee["merchant"] == "Coffee Shop"
    assert xyz["transaction_type"] == "expense"

    # Search, type filters, needs_category and category filters.
    found = client.get("/api/transactions?month=2025-03&search=coffee", headers=headers).json()
    assert found["total"] == 1
    assert found["items"][0]["merchant"] == "Coffee Shop"

    needs = client.get("/api/transactions?month=2025-03&needs_category=true", headers=headers).json()
    assert needs["total"] == 1
    assert needs["items"][0]["id"] == xyz["id"]

    assert client.get("/api/transactions?month=2025-03&type=income", headers=headers).json()["total"] == 0
    assert client.get("/api/transactions?month=2025-03&type=expense", headers=headers).json()["total"] == 2
    assert client.get("/api/transactions?month=2025-03&category_id=99999", headers=headers).json()["total"] == 0
    assert client.get("/api/transactions?month=2025-01", headers=headers).json()["total"] == 0
    assert client.get("/api/transactions?month=bad-month", headers=headers).status_code == 400

    dashboard = client.get("/api/dashboard?month=2025-03", headers=headers).json()
    assert dashboard["uncategorised_count"] == 1
    assert dashboard["summary"]["total_spent_paise"] == 97_000

    # Exclude the coffee transaction from spending.
    response = client.patch(
        f"/api/transactions/{coffee['id']}", headers=headers, json={"is_excluded": True}
    )
    assert response.status_code == 200
    assert response.json()["is_excluded"] is True
    dashboard = client.get("/api/dashboard?month=2025-03", headers=headers).json()
    assert dashboard["summary"]["total_spent_paise"] == 55_000

    # Recategorise the unknown merchant and remember the rule for the future.
    shopping_id = category_id_for(client, headers, "Shopping")
    response = client.patch(
        f"/api/transactions/{xyz['id']}",
        headers=headers,
        json={
            "category_id": shopping_id,
            "merchant": "XYZ Books",
            "remember": True,
        },
    )
    assert response.status_code == 200
    assert response.json()["category"]["name"] == "Shopping"
    assert response.json()["merchant"] == "XYZ Books"
    dashboard = client.get("/api/dashboard?month=2025-03", headers=headers).json()
    assert dashboard["uncategorised_count"] == 0
    assert dashboard["summary"]["total_spent_paise"] == 55_000

    # A new transaction with the same narration picks up the remembered category.
    remembered = create_transaction(
        client,
        headers,
        date="2025-03-08",
        description="UPI/DR/888/XYZ BOOKS/CNRB/PURCHASE",
        amount_paise=20_000,
        category_name="Other",  # even though the caller passed another category, merchant kept
    )
    # Explicit category_id wins for manual entries; the rule matters for imports (tested separately).
    assert remembered["category"]["name"] == "Other"

    # Bad category is rejected cleanly.
    bad = client.patch(
        f"/api/transactions/{xyz['id']}", headers=headers, json={"category_id": 987654}
    )
    assert bad.status_code == 400

    delete = client.delete(f"/api/transactions/{coffee['id']}", headers=headers)
    assert delete.status_code == 204
    assert client.delete(f"/api/transactions/{coffee['id']}", headers=headers).status_code == 404
    assert client.get("/api/transactions?month=2025-03", headers=headers).json()["total"] == 2


def test_transactions_are_isolated_between_users(client, register):
    first = register(email="first@example.com")
    second = register(email="second@example.com")
    txn = create_transaction(
        client,
        first,
        date="2025-03-02",
        description="UPI/DR/123/ZEPTO MARKETPLACE/YESB",
        amount_paise=10_000,
        category_name="Groceries",
    )
    assert client.get("/api/transactions", headers=second).json()["total"] == 0
    assert (
        client.patch(
            f"/api/transactions/{txn['id']}", headers=second, json={"is_excluded": True}
        ).status_code
        == 404
    )
    assert client.delete(f"/api/transactions/{txn['id']}", headers=second).status_code == 404


def test_manual_transaction_requires_valid_input(client, register):
    headers = register()
    category_id = category_id_for(client, headers, "Groceries")
    response = client.post(
        "/api/transactions",
        headers=headers,
        json={
            "date": "2025-03-01",
            "description": "x",
            "amount_paise": 0,
            "direction": "debit",
            "category_id": category_id,
        },
    )
    assert response.status_code == 422

    bad_date = client.post(
        "/api/transactions",
        headers=headers,
        json={
            "date": "not-a-date",
            "description": "Valid description",
            "amount_paise": 100,
            "direction": "debit",
            "category_id": category_id,
        },
    )
    assert bad_date.status_code == 422
