from tests.helpers import (
    category_id_for,
    create_account,
    make_csv,
    upload_csv,
)

SAMPLE_ROWS = [
    ["02/03/2025", "UPI/DR/408812345672/ZEPTO MARKETPLACE/YESB/PAYMENT", "1,248.00", "", "10,000.00"],
    ["03/03/2025", "POS 46151234 ZOMATO LTD", "742.00", "", "9,258.00"],
    ["04/03/2025", "UPI/DR/408812345681/CRED CLUB/CREDIT CARD", "9,500.00", "", "5,000.00"],
    ["05/03/2025", "UPI/DR/408812345683/VIKRAM STORE/CNRB/PURCHASE", "530.00", "", "4,470.00"],
    ["01/03/2025", "NEFT CR ACME TECHNOLOGIES SALARY", "", "1,25,000.00", "1,25,000.00"],
]


def test_upload_preview_commit_and_duplicate_detection(client, register):
    headers = register()
    account_id = create_account(client, headers)
    content = make_csv(SAMPLE_ROWS)

    upload = upload_csv(client, headers, account_id, content)
    assert upload.status_code == 201, upload.text
    preview = upload.json()
    assert preview["status"] == "review"
    assert preview["row_count"] == 5
    assert preview["debit_count"] == 4
    assert preview["credit_count"] == 1
    assert preview["total_debit_paise"] == 1_202_000
    assert preview["total_credit_paise"] == 12_500_000
    assert preview["duplicate_count"] == 0
    assert preview["parser"] == "csv"
    assert preview["bank_name"] == "Test Bank"  # falls back to the account's bank
    assert len(preview["rows"]) == 5

    rows_by_merchant = {row["merchant"]: row for row in preview["rows"]}
    assert rows_by_merchant["Zepto"]["category_name"] == "Groceries"
    assert rows_by_merchant["Zomato"]["category_name"] == "Food & Dining"
    assert rows_by_merchant["Salary"]["category_name"] == "Income"
    assert rows_by_merchant["Salary"]["direction"] == "credit"
    assert rows_by_merchant["Salary"]["transaction_type"] == "income"
    cred = rows_by_merchant["Credit Card / Self Transfer"]
    assert cred["category_name"] == "Transfers"
    assert cred["transaction_type"] == "transfer"
    assert cred["is_excluded"] is True
    uncategorised = next(row for row in preview["rows"] if row["category_name"] == "Uncategorized")
    assert uncategorised["merchant"] == "Vikram Store"

    # Reopen the pending import for review.
    reopen = client.get(f"/api/imports/{preview['id']}", headers=headers)
    assert reopen.status_code == 200
    assert len(reopen.json()["rows"]) == 5

    # Recategorise the unknown merchant while confirming.
    shopping_id = category_id_for(client, headers, "Shopping")
    commit = client.post(
        f"/api/imports/{preview['id']}/commit",
        headers=headers,
        json={
            "row_indexes": [row["row_index"] for row in preview["rows"]],
            "overrides": [
                {"row_index": uncategorised["row_index"], "category_id": shopping_id}
            ],
        },
    )
    assert commit.status_code == 200, commit.text
    result = commit.json()
    assert result["imported_count"] == 5
    assert result["skipped_count"] == 0
    record = result["import_record"]
    assert record["status"] == "completed"
    assert record["imported_count"] == 5
    assert record["total_debit_paise"] == 1_202_000
    assert record["debit_count"] == 4

    transactions = client.get("/api/transactions?month=2025-03&limit=100", headers=headers).json()
    assert transactions["total"] == 5
    by_merchant = {txn["merchant"]: txn for txn in transactions["items"]}
    assert by_merchant["Vikram Store"]["category"]["name"] == "Shopping"
    assert by_merchant["Zepto"]["category"]["name"] == "Groceries"
    assert by_merchant["Salary"]["transaction_type"] == "income"
    assert by_merchant["Credit Card / Self Transfer"]["is_excluded"] is True

    dashboard = client.get("/api/dashboard?month=2025-03", headers=headers).json()
    # 1,248 + 742 + 530 = 2,520 rupees; credit card payment is excluded.
    assert dashboard["summary"]["total_spent_paise"] == 252_000
    assert dashboard["summary"]["total_income_paise"] == 12_500_000
    assert dashboard["uncategorised_count"] == 0

    # Committing the same import twice is rejected.
    again = client.post(f"/api/imports/{preview['id']}/commit", headers=headers, json={})
    assert again.status_code == 409

    # Re-uploading the same file flags every row as a duplicate and skips them all.
    reupload = upload_csv(client, headers, account_id, content)
    assert reupload.status_code == 201
    re_preview = reupload.json()
    assert re_preview["duplicate_count"] == 5
    assert all(row["duplicate"] for row in re_preview["rows"])

    re_commit = client.post(
        f"/api/imports/{re_preview['id']}/commit",
        headers=headers,
        json={"row_indexes": [row["row_index"] for row in re_preview["rows"]]},
    )
    assert re_commit.status_code == 200
    assert re_commit.json()["imported_count"] == 0
    assert re_commit.json()["skipped_count"] == 5
    assert (
        client.get("/api/transactions?month=2025-03&limit=100", headers=headers).json()["total"]
        == 5
    )

    history = client.get("/api/imports", headers=headers).json()
    assert len(history) == 2
    assert all(item["status"] == "completed" for item in history)


def test_cancel_import_and_invalid_commit_requests(client, register):
    headers = register()
    account_id = create_account(client, headers)
    content = make_csv(
        [["10/03/2025", "UPI/DR/1/ZEPTO MARKETPLACE/YESB", "499.00", "", ""]]
    )
    upload = upload_csv(client, headers, account_id, content).json()

    empty_selection = client.post(
        f"/api/imports/{upload['id']}/commit", headers=headers, json={"row_indexes": []}
    )
    assert empty_selection.status_code == 400

    bad_row = client.post(
        f"/api/imports/{upload['id']}/commit", headers=headers, json={"row_indexes": [99]}
    )
    assert bad_row.status_code == 400

    bad_override = client.post(
        f"/api/imports/{upload['id']}/commit",
        headers=headers,
        json={"overrides": [{"row_index": 0, "category_id": 987654}]},
    )
    assert bad_override.status_code == 400

    cancel = client.post(f"/api/imports/{upload['id']}/cancel", headers=headers)
    assert cancel.status_code == 200
    assert cancel.json()["status"] == "cancelled"

    commit_cancelled = client.post(
        f"/api/imports/{upload['id']}/commit", headers=headers, json={}
    )
    assert commit_cancelled.status_code == 409

    second_cancel = client.post(f"/api/imports/{upload['id']}/cancel", headers=headers)
    assert second_cancel.status_code == 409

    assert client.get("/api/transactions", headers=headers).json()["total"] == 0


def test_invalid_uploads_and_tenant_isolation(client, register):
    first = register(email="first@example.com")
    second = register(email="second@example.com")
    account_id = create_account(client, first)

    def post_file(filename: str, data: bytes, mime: str = "text/csv", acct: int | None = None):
        return client.post(
            "/api/imports/upload",
            headers=first,
            data={"account_id": str(acct if acct is not None else account_id)},
            files={"file": (filename, data, mime)},
        )

    unsupported = post_file("statement.txt", b"hello")
    assert unsupported.status_code == 400
    assert "Unsupported file type" in unsupported.json()["detail"]

    empty = post_file("empty.csv", b"")
    assert empty.status_code == 400
    assert "empty" in empty.json()["detail"].lower()

    no_header = post_file("random.csv", b"hello,world\n1,2\n")
    assert no_header.status_code == 400
    assert "transaction rows" in no_header.json()["detail"].lower()

    wrong_account = post_file("s.csv", make_csv(SAMPLE_ROWS[:1]), acct=99999)
    assert wrong_account.status_code == 400

    second_account = create_account(client, second, name="Second Savings")
    cross_account = post_file("s.csv", make_csv(SAMPLE_ROWS[:1]), acct=second_account)
    assert cross_account.status_code == 400

    # One user cannot see or process another user's import.
    pending = upload_csv(client, first, account_id, make_csv(SAMPLE_ROWS[:1])).json()
    assert client.get(f"/api/imports/{pending['id']}", headers=second).status_code == 404
    assert (
        client.post(f"/api/imports/{pending['id']}/commit", headers=second, json={}).status_code
        == 404
    )
    assert client.get("/api/imports", headers=second).json() == []


def test_remembered_rule_applies_to_future_imports(client, register):
    headers = register()
    account_id = create_account(client, headers)
    first_csv = make_csv(
        [["11/03/2025", "UPI/DR/408812345999/XYZ BOOKS/CNRB/PURCHASE", "550.00", "", ""]]
    )
    preview = upload_csv(client, headers, account_id, first_csv).json()
    row = preview["rows"][0]
    assert row["category_name"] == "Uncategorized"

    commit = client.post(
        f"/api/imports/{preview['id']}/commit",
        headers=headers,
        json={"row_indexes": [0], "overrides": [{"row_index": 0, "category_id": row["category_id"]}]},
    )
    assert commit.status_code == 200
    txn = client.get("/api/transactions?month=2025-03", headers=headers).json()["items"][0]

    shopping_id = category_id_for(client, headers, "Shopping")
    patch = client.patch(
        f"/api/transactions/{txn['id']}",
        headers=headers,
        json={"category_id": shopping_id, "merchant": "XYZ Books", "remember": True},
    )
    assert patch.status_code == 200
    assert patch.json()["category"]["name"] == "Shopping"

    second_csv = make_csv(
        [["12/03/2025", "UPI/DR/777777/XYZ BOOKS/CNRB/ORDER", "725.00", "", ""]]
    )
    next_preview = upload_csv(client, headers, account_id, second_csv).json()
    next_row = next_preview["rows"][0]
    assert next_row["merchant"] == "XYZ Books"
    assert next_row["category_name"] == "Shopping"
    assert next_row["transaction_type"] == "expense"
    assert next_preview["duplicate_count"] == 0


def test_identical_rows_in_one_statement_import_separately(client, register):
    headers = register()
    account_id = create_account(client, headers)
    content = make_csv(
        [
            ["13/03/2025", "UPI/DR/123456/THIRD WAVE COFFEE/HDFC", "220.00", "", ""],
            ["13/03/2025", "UPI/DR/123456/THIRD WAVE COFFEE/HDFC", "220.00", "", ""],
        ]
    )
    preview = upload_csv(client, headers, account_id, content).json()
    assert preview["row_count"] == 2
    assert preview["duplicate_count"] == 0
    commit = client.post(
        f"/api/imports/{preview['id']}/commit",
        headers=headers,
        json={"row_indexes": [0, 1]},
    )
    assert commit.json()["imported_count"] == 2

    reupload = upload_csv(client, headers, account_id, content).json()
    assert reupload["duplicate_count"] == 2
    re_commit = client.post(
        f"/api/imports/{reupload['id']}/commit",
        headers=headers,
        json={"row_indexes": [0, 1]},
    )
    assert re_commit.json()["imported_count"] == 0
    assert re_commit.json()["skipped_count"] == 2
    assert (
        client.get("/api/transactions?month=2025-03&limit=100", headers=headers).json()["total"]
        == 2
    )


def test_sample_statement_is_parseable(client, register):
    sample = client.get("/api/imports/sample-statement.csv")
    assert sample.status_code == 200
    assert sample.headers["content-type"].startswith("text/csv")
    assert "paisa-sample-statement.csv" in sample.headers["content-disposition"]

    headers = register()
    account_id = create_account(client, headers)
    preview = upload_csv(client, headers, account_id, sample.content).json()
    assert preview["row_count"] == 16
    assert preview["duplicate_count"] == 0
    merchants = {row["merchant"] for row in preview["rows"]}
    assert {"Zepto", "Zomato", "Swiggy", "Uber", "Amazon", "Netflix", "Salary"} <= merchants
    categories = {row["category_name"] for row in preview["rows"]}
    assert {"Groceries", "Food & Dining", "Transport", "Shopping", "Income", "Transfers", "Investments"} <= categories
