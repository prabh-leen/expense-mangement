from tests.helpers import create_transaction


def _make_expense(client, headers, amount_paise: int = 200_000, date: str = "2025-03-14"):
    return create_transaction(
        client,
        headers,
        date=date,
        description="POS 46151234 ZOMATO LTD",
        amount_paise=amount_paise,
        category_name="Food & Dining",
    )


def test_create_split_validation_balances_settlements_and_dashboard(client, register):
    headers = register()
    txn = _make_expense(client, headers, 200_000)

    # Expenses start counting fully before any split.
    dashboard = client.get("/api/dashboard?month=2025-03", headers=headers).json()
    assert dashboard["summary"]["total_spent_paise"] == 200_000
    assert dashboard["owed_to_you_paise"] == 0

    # Validation: shares cannot cover the full bill.
    too_much = client.post(
        "/api/splits",
        headers=headers,
        json={
            "transaction_id": txn["id"],
            "shares": [
                {"member_name": "Priya", "share_paise": 120_000},
                {"member_name": "Rohan", "share_paise": 80_000},
            ],
        },
    )
    assert too_much.status_code == 400
    assert "less than the total bill" in too_much.json()["detail"]

    # Validation: duplicate names (case-insensitive).
    duplicate = client.post(
        "/api/splits",
        headers=headers,
        json={
            "transaction_id": txn["id"],
            "shares": [
                {"member_name": "Priya", "share_paise": 50_000},
                {"member_name": "priya", "share_paise": 50_000},
            ],
        },
    )
    assert duplicate.status_code == 400
    assert "more than once" in duplicate.json()["detail"]

    # Validation: reserved self names are rejected.
    reserved = client.post(
        "/api/splits",
        headers=headers,
        json={"transaction_id": txn["id"], "shares": [{"member_name": "Me", "share_paise": 50_000}]},
    )
    assert reserved.status_code == 400

    # Validation: at least one friend.
    empty = client.post(
        "/api/splits", headers=headers, json={"transaction_id": txn["id"], "shares": []}
    )
    assert empty.status_code == 422

    # Create a valid split: total 2,000; friends 600 + 400; your share 1,000.
    created = client.post(
        "/api/splits",
        headers=headers,
        json={
            "transaction_id": txn["id"],
            "note": "Sunday dinner",
            "shares": [
                {"member_name": "priya", "share_paise": 60_000},
                {"member_name": "Rohan", "share_paise": 40_000},
            ],
        },
    )
    assert created.status_code == 201, created.text
    split = created.json()
    assert split["total_paise"] == 200_000
    assert split["my_share_paise"] == 100_000
    assert split["others_total_paise"] == 100_000
    assert split["note"] == "Sunday dinner"
    shares = {share["member_name"]: share for share in split["shares"]}
    assert shares["Priya"]["share_paise"] == 60_000
    assert shares["Rohan"]["share_paise"] == 40_000
    assert shares["You"]["is_me"] is True
    assert shares["You"]["share_paise"] == 100_000

    # Cannot split the same transaction twice.
    second = client.post(
        "/api/splits",
        headers=headers,
        json={"transaction_id": txn["id"], "shares": [{"member_name": "Neha", "share_paise": 10_000}]},
    )
    assert second.status_code == 409

    # Dashboard now counts only your share and reports the recovered amount.
    dashboard = client.get("/api/dashboard?month=2025-03", headers=headers).json()
    assert dashboard["summary"]["total_spent_paise"] == 100_000
    assert dashboard["summary"]["split_recovered_paise"] == 100_000
    assert dashboard["categories"][0]["amount_paise"] == 100_000
    assert dashboard["owed_to_you_paise"] == 100_000
    # Recent transaction carries split info.
    recent = dashboard["recent_transactions"][0]
    assert recent["split"]["my_share_paise"] == 100_000
    assert recent["split"]["others_total_paise"] == 100_000

    balances = client.get("/api/splits/balances", headers=headers).json()
    assert balances["total_outstanding_paise"] == 100_000
    assert balances["total_split_paise"] == 200_000
    assert balances["total_my_share_paise"] == 100_000
    assert balances["total_others_share_paise"] == 100_000
    assert balances["total_settled_paise"] == 0
    people = {person["person_name"]: person for person in balances["people"]}
    assert people["Priya"] == {
        "person_name": "Priya",
        "owed_paise": 60_000,
        "settled_paise": 0,
        "balance_paise": 60_000,
    }
    assert people["Rohan"]["balance_paise"] == 40_000
    assert balances["settlements"] == []

    # Settlement validation.
    too_much_settlement = client.post(
        "/api/splits/settlements",
        headers=headers,
        json={"person_name": "Priya", "amount_paise": 70_000, "date": "2025-03-20"},
    )
    assert too_much_settlement.status_code == 400
    assert "more than Priya owes" in too_much_settlement.json()["detail"]

    unknown = client.post(
        "/api/splits/settlements",
        headers=headers,
        json={"person_name": "Neha", "amount_paise": 10_000, "date": "2025-03-20"},
    )
    assert unknown.status_code == 400

    zero = client.post(
        "/api/splits/settlements",
        headers=headers,
        json={"person_name": "Priya", "amount_paise": 0, "date": "2025-03-20"},
    )
    assert zero.status_code == 422

    # Record a partial payment from Priya.
    settlement = client.post(
        "/api/splits/settlements",
        headers=headers,
        json={
            "person_name": "priya",
            "amount_paise": 25_000,
            "date": "2025-03-20",
            "note": "UPI transfer",
        },
    )
    assert settlement.status_code == 201, settlement.text
    assert settlement.json()["person_name"] == "Priya"
    assert settlement.json()["amount_paise"] == 25_000

    balances = client.get("/api/splits/balances", headers=headers).json()
    people = {person["person_name"]: person for person in balances["people"]}
    assert people["Priya"]["settled_paise"] == 25_000
    assert people["Priya"]["balance_paise"] == 35_000
    assert balances["total_outstanding_paise"] == 75_000
    assert balances["total_settled_paise"] == 25_000
    assert len(balances["settlements"]) == 1

    # Settling up does not change spending or income on the dashboard.
    dashboard = client.get("/api/dashboard?month=2025-03", headers=headers).json()
    assert dashboard["summary"]["total_spent_paise"] == 100_000
    assert dashboard["summary"]["total_income_paise"] == 0
    assert dashboard["owed_to_you_paise"] == 75_000

    # Pay off the rest of Priya's balance.
    full = client.post(
        "/api/splits/settlements",
        headers=headers,
        json={"person_name": "Priya", "amount_paise": 35_000, "date": "2025-03-21"},
    )
    assert full.status_code == 201
    balances = client.get("/api/splits/balances", headers=headers).json()
    people = {person["person_name"]: person for person in balances["people"]}
    assert people["Priya"]["balance_paise"] == 0
    assert people["Priya"]["settled_paise"] == 60_000
    assert balances["total_outstanding_paise"] == 40_000

    # Overpaying a settled person is rejected.
    overpay = client.post(
        "/api/splits/settlements",
        headers=headers,
        json={"person_name": "Priya", "amount_paise": 100, "date": "2025-03-22"},
    )
    assert overpay.status_code == 400

    # Edit shares and note: friends now owe 500 + 300, so your share becomes 1,200.
    updated = client.patch(
        f"/api/splits/{split['id']}",
        headers=headers,
        json={
            "note": "Dinner + dessert",
            "shares": [
                {"member_name": "Priya", "share_paise": 50_000},
                {"member_name": "Rohan", "share_paise": 30_000},
            ],
        },
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["my_share_paise"] == 120_000
    assert updated.json()["others_total_paise"] == 80_000
    assert updated.json()["note"] == "Dinner + dessert"

    dashboard = client.get("/api/dashboard?month=2025-03", headers=headers).json()
    assert dashboard["summary"]["total_spent_paise"] == 120_000
    assert dashboard["summary"]["split_recovered_paise"] == 80_000
    # Priya had already paid 60,000, so lowering her share to 50,000 leaves her
    # 10,000 overpaid (shown as a negative balance, never as outstanding).
    balances = client.get("/api/splits/balances", headers=headers).json()
    people = {person["person_name"]: person for person in balances["people"]}
    assert people["Priya"]["balance_paise"] == -10_000
    assert people["Rohan"]["balance_paise"] == 30_000
    assert balances["total_outstanding_paise"] == 30_000

    # Delete the partial 25,000 settlement: Priya's paid amount drops to 35,000.
    settlement_id = next(
        item["id"] for item in balances["settlements"] if item["amount_paise"] == 25_000
    )
    deleted = client.delete(f"/api/splits/settlements/{settlement_id}", headers=headers)
    assert deleted.status_code == 204
    assert client.delete(f"/api/splits/settlements/{settlement_id}", headers=headers).status_code == 404
    balances = client.get("/api/splits/balances", headers=headers).json()
    people = {person["person_name"]: person for person in balances["people"]}
    assert people["Priya"]["settled_paise"] == 35_000
    assert people["Priya"]["balance_paise"] == 15_000
    assert people["Rohan"]["balance_paise"] == 30_000
    assert balances["total_outstanding_paise"] == 45_000

    # Remove the split: full expense counts again and no further amount is outstanding.
    removed = client.delete(f"/api/splits/{split['id']}", headers=headers)
    assert removed.status_code == 204
    assert client.get("/api/splits", headers=headers).json() == []
    dashboard = client.get("/api/dashboard?month=2025-03", headers=headers).json()
    assert dashboard["summary"]["total_spent_paise"] == 200_000
    assert dashboard["summary"]["split_recovered_paise"] == 0
    assert dashboard["owed_to_you_paise"] == 0
    balances = client.get("/api/splits/balances", headers=headers).json()
    assert balances["total_outstanding_paise"] == 0
    # The transaction is no longer marked as split.
    txn_after = client.get("/api/transactions?month=2025-03", headers=headers).json()["items"][0]
    assert txn_after["split"] is None


def test_only_expenses_can_be_split_and_other_users_are_isolated(client, register):
    first = register(email="first@example.com")
    second = register(email="second@example.com")

    income = create_transaction(
        client,
        first,
        date="2025-03-01",
        description="NEFT CR SALARY",
        amount_paise=500_000,
        category_name="Income",
        direction="credit",
    )
    response = client.post(
        "/api/splits",
        headers=first,
        json={"transaction_id": income["id"], "shares": [{"member_name": "Priya", "share_paise": 10_000}]},
    )
    assert response.status_code == 400
    assert "Only expense transactions" in response.json()["detail"]

    transfer = create_transaction(
        client,
        first,
        date="2025-03-02",
        description="UPI/DR/CRED CLUB/CREDIT CARD",
        amount_paise=500_000,
        category_name="Transfers",
    )
    response = client.post(
        "/api/splits",
        headers=first,
        json={"transaction_id": transfer["id"], "shares": [{"member_name": "Priya", "share_paise": 10_000}]},
    )
    assert response.status_code == 400

    expense = _make_expense(client, first, 100_000)
    created = client.post(
        "/api/splits",
        headers=first,
        json={"transaction_id": expense["id"], "shares": [{"member_name": "Priya", "share_paise": 25_000}]},
    )
    assert created.status_code == 201
    split_id = created.json()["id"]

    # Second user sees nothing and cannot modify the first user's split.
    assert client.get("/api/splits", headers=second).json() == []
    assert client.get("/api/splits/balances", headers=second).json()["total_outstanding_paise"] == 0
    assert client.patch(f"/api/splits/{split_id}", headers=second, json={"note": "hack"}).status_code == 404
    assert client.delete(f"/api/splits/{split_id}", headers=second).status_code == 404
    assert (
        client.post(
            "/api/splits",
            headers=second,
            json={"transaction_id": expense["id"], "shares": [{"member_name": "Neha", "share_paise": 100}]},
        ).status_code
        == 404
    )
    assert (
        client.post(
            "/api/splits/settlements",
            headers=second,
            json={"person_name": "Priya", "amount_paise": 100, "date": "2025-03-20"},
        ).status_code
        == 400
    )


def test_excluding_a_split_transaction_hides_spending_but_keeps_the_debt(client, register):
    headers = register()
    expense = _make_expense(client, headers, 100_000)
    created = client.post(
        "/api/splits",
        headers=headers,
        json={"transaction_id": expense["id"], "shares": [{"member_name": "Priya", "share_paise": 25_000}]},
    )
    assert created.status_code == 201

    excluded = client.patch(
        f"/api/transactions/{expense['id']}", headers=headers, json={"is_excluded": True}
    )
    assert excluded.status_code == 200
    dashboard = client.get("/api/dashboard?month=2025-03", headers=headers).json()
    assert dashboard["summary"]["total_spent_paise"] == 0
    assert dashboard["summary"]["split_recovered_paise"] == 0
    assert dashboard["owed_to_you_paise"] == 25_000
    balances = client.get("/api/splits/balances", headers=headers).json()
    assert balances["total_outstanding_paise"] == 25_000
    assert balances["people"][0]["person_name"] == "Priya"


def test_deleting_a_transaction_also_removes_its_split(client, register):
    headers = register()
    expense = _make_expense(client, headers, 120_000)
    created = client.post(
        "/api/splits",
        headers=headers,
        json={"transaction_id": expense["id"], "shares": [{"member_name": "Priya", "share_paise": 40_000}]},
    )
    assert created.status_code == 201
    assert client.get("/api/splits/balances", headers=headers).json()["total_outstanding_paise"] == 40_000

    deleted = client.delete(f"/api/transactions/{expense['id']}", headers=headers)
    assert deleted.status_code == 204
    assert client.get("/api/splits", headers=headers).json() == []
    assert client.get("/api/splits/balances", headers=headers).json()["total_outstanding_paise"] == 0
    dashboard = client.get("/api/dashboard?month=2025-03", headers=headers).json()
    assert dashboard["summary"]["total_spent_paise"] == 0


def test_unequal_split_rounding_and_remainder_to_you(client, register):
    headers = register()
    # 1,000 paise split equally among 3 people -> 333 each, remainder 1 paise to you.
    expense = _make_expense(client, headers, 1_000)
    created = client.post(
        "/api/splits",
        headers=headers,
        json={
            "transaction_id": expense["id"],
            "shares": [
                {"member_name": "Priya", "share_paise": 333},
                {"member_name": "Rohan", "share_paise": 333},
            ],
        },
    )
    assert created.status_code == 201
    assert created.json()["my_share_paise"] == 334
    assert created.json()["others_total_paise"] == 666
    dashboard = client.get("/api/dashboard?month=2025-03", headers=headers).json()
    assert dashboard["summary"]["total_spent_paise"] == 334
    assert dashboard["owed_to_you_paise"] == 666
