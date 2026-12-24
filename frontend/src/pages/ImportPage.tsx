import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  History,
  LoaderCircle,
  Lock,
  Plus,
  ShieldCheck,
  UploadCloud,
  X,
  XCircle,
} from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { useToast } from "../context/ToastContext";
import { api, apiUrl, isLocalApi } from "../lib/api";
import { buildSampleStatementCsv } from "../lib/local/localApi";
import {
  formatBytes,
  formatDate,
  formatINR,
  formatTimestamp,
  pluralize,
} from "../lib/format";
import type {
  BankAccount,
  Category,
  ImportCommitResult,
  ImportPreview,
  ImportRecord,
  ImportRow,
} from "../lib/types";

const SUPPORTED = ["csv", "xlsx", "pdf"];
const MAX_BYTES = 10 * 1024 * 1024;

function extensionOf(name: string): string {
  return name.split(".").pop()?.toLowerCase() ?? "";
}

function FileTypeIcon({ type, className = "" }: { type: string; className?: string }) {
  if (type === "pdf") return <FileText size={20} className={className} />;
  return <FileSpreadsheet size={20} className={className} />;
}

function parserLabel(parser: string | null): string | null {
  switch (parser) {
    case "csv":
      return "CSV rows";
    case "xlsx":
      return "Excel sheet";
    case "pdf-table":
      return "PDF tables";
    case "pdf-text":
      return "PDF text · best-effort";
    case "pdf-ocr":
      return "PDF OCR · in-browser";
    default:
      return null;
  }
}

function statusMeta(status: ImportRecord["status"]): { label: string; classes: string; icon: typeof CheckCircle2 } {
  switch (status) {
    case "completed":
      return { label: "Completed", classes: "bg-[#e4f4ec] text-forest-600", icon: CheckCircle2 };
    case "review":
      return { label: "Needs review", classes: "bg-[#fff3d6] text-[#7a5a14]", icon: Clock };
    case "cancelled":
      return { label: "Cancelled", classes: "bg-ink/[0.06] text-ink-soft", icon: XCircle };
    default:
      return { label: "Failed", classes: "bg-coral-soft text-[#a6432c]", icon: AlertCircle };
  }
}

interface AccountFormState {
  name: string;
  bank_name: string;
  account_last4: string;
}

const EMPTY_ACCOUNT_FORM: AccountFormState = { name: "", bank_name: "", account_last4: "" };

export function ImportPage() {
  const { push } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [accounts, setAccounts] = useState<BankAccount[] | null>(null);
  const [history, setHistory] = useState<ImportRecord[] | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<number | null>(null);
  const [initialError, setInitialError] = useState<string | null>(null);
  const [loadingInitial, setLoadingInitial] = useState(true);

  const [addingAccount, setAddingAccount] = useState(false);
  const [accountForm, setAccountForm] = useState<AccountFormState>(EMPTY_ACCOUNT_FORM);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [accountSaving, setAccountSaving] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pdfPassword, setPdfPassword] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [included, setIncluded] = useState<Set<number>>(new Set());
  const [committing, setCommitting] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [resumingId, setResumingId] = useState<number | null>(null);

  const [success, setSuccess] = useState<ImportCommitResult | null>(null);
  const [sampleHref, setSampleHref] = useState("");

  useEffect(() => {
    if (!isLocalApi) {
      setSampleHref(apiUrl("/api/imports/sample-statement.csv"));
      return;
    }
    const blob = new Blob([buildSampleStatementCsv()], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    setSampleHref(url);
    return () => URL.revokeObjectURL(url);
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const records = await api.get<ImportRecord[]>("/imports");
      setHistory(records);
    } catch (err) {
      setHistory([]);
      push(err instanceof Error ? err.message : "Could not load import history.", "error");
    }
  }, [push]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingInitial(true);
      setInitialError(null);
      try {
        const [list, records, cats] = await Promise.all([
          api.get<BankAccount[]>("/accounts"),
          api.get<ImportRecord[]>("/imports"),
          api.get<Category[]>("/categories"),
        ]);
        if (cancelled) return;
        setAccounts(list);
        setSelectedAccountId(list[0]?.id ?? null);
        if (list.length === 0) setAddingAccount(true);
        setHistory(records);
        setCategories(cats);
      } catch (err) {
        if (!cancelled) {
          setInitialError(err instanceof Error ? err.message : "Could not load the import page.");
        }
      } finally {
        if (!cancelled) setLoadingInitial(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedAccount = accounts?.find((account) => account.id === selectedAccountId) ?? null;
  const fileExt = selectedFile ? extensionOf(selectedFile.name) : "";

  const handleFile = (file: File | null) => {
    setUploadError(null);
    if (!file) return;
    const ext = extensionOf(file.name);
    if (!SUPPORTED.includes(ext)) {
      setUploadError("That file type isn't supported. Upload a CSV, XLSX or PDF bank statement.");
      return;
    }
    if (file.size === 0) {
      setUploadError("That file is empty. Pick another statement.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setUploadError("That file is larger than 10 MB. Try exporting a smaller date range.");
      return;
    }
    setSelectedFile(file);
    setPdfPassword("");
  };

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDragOver(false);
    handleFile(event.dataTransfer.files?.[0] ?? null);
  };

  const clearSelectedFile = () => {
    setSelectedFile(null);
    setPdfPassword("");
    setUploadError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleUpload = async () => {
    setUploadError(null);
    if (!selectedFile) {
      setUploadError("Choose a statement file first.");
      return;
    }
    if (!selectedAccountId) {
      setUploadError("Add a bank account before importing a statement.");
      setAddingAccount(true);
      return;
    }
    const form = new FormData();
    form.append("file", selectedFile);
    form.append("account_id", String(selectedAccountId));
    if (fileExt === "pdf" && pdfPassword) form.append("password", pdfPassword);

    setUploading(true);
    setUploadStatus(null);
    try {
      const result = await api.upload<ImportPreview>("/imports/upload", form, setUploadStatus);
      setPreview(result);
      setRows(result.rows);
      setIncluded(new Set(result.rows.filter((row) => !row.duplicate).map((row) => row.row_index)));
      setCommitError(null);
      setSuccess(null);
      setSelectedFile(null);
      setPdfPassword("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      void loadHistory();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Could not read that statement.");
    } finally {
      setUploading(false);
      setUploadStatus(null);
    }
  };

  const handleAddAccount = async () => {
    setAccountError(null);
    const name = accountForm.name.trim();
    const bank = accountForm.bank_name.trim();
    const last4 = accountForm.account_last4.trim();
    if (name.length < 2) {
      setAccountError("Give this account a name, like “HDFC Savings”.");
      return;
    }
    if (bank.length < 2) {
      setAccountError("Enter the bank name, like “HDFC Bank”.");
      return;
    }
    if (last4 && !/^\d{4}$/.test(last4)) {
      setAccountError("Last 4 digits should be exactly four numbers, or leave it blank.");
      return;
    }
    setAccountSaving(true);
    try {
      const created = await api.post<BankAccount>("/accounts", {
        name,
        bank_name: bank,
        account_last4: last4 || null,
      });
      setAccounts((current) => [...(current ?? []), created]);
      setSelectedAccountId(created.id);
      setAccountForm(EMPTY_ACCOUNT_FORM);
      setAddingAccount(false);
      push("Bank account added.", "success");
    } catch (err) {
      setAccountError(err instanceof Error ? err.message : "Could not add the account.");
    } finally {
      setAccountSaving(false);
    }
  };

  const updateRowCategory = (rowIndex: number, nextCategoryId: number) => {
    const category = categories.find((item) => item.id === nextCategoryId);
    if (!category) return;
    setRows((current) =>
      current.map((row) => {
        if (row.row_index !== rowIndex) return row;
        const transactionType =
          category.kind === "income"
            ? "income"
            : category.kind === "transfer"
              ? "transfer"
              : row.direction === "credit"
                ? "refund"
                : "expense";
        return {
          ...row,
          category_id: category.id,
          category_name: category.name,
          category_color: category.color,
          transaction_type: transactionType,
          is_excluded: category.kind === "transfer",
        };
      }),
    );
    setCommitError(null);
  };

  const toggleRow = (rowIndex: number, checked: boolean) => {
    setIncluded((current) => {
      const next = new Set(current);
      if (checked) next.add(rowIndex);
      else next.delete(rowIndex);
      return next;
    });
    setCommitError(null);
  };

  const selectableRows = useMemo(() => rows.filter((row) => !row.duplicate), [rows]);
  const allSelected =
    selectableRows.length > 0 && selectableRows.every((row) => included.has(row.row_index));
  const selectedRows = useMemo(
    () => rows.filter((row) => included.has(row.row_index)),
    [rows, included],
  );

  const toggleAll = () => {
    setIncluded((current) => {
      const next = new Set(current);
      if (allSelected) {
        selectableRows.forEach((row) => next.delete(row.row_index));
      } else {
        selectableRows.forEach((row) => next.add(row.row_index));
      }
      return next;
    });
  };

  const selectedOutflow = useMemo(() => {
    return selectedRows.reduce((sum, row) => {
      if (row.transaction_type === "transfer") return sum;
      if (row.direction === "debit") return sum + row.amount_paise;
      if (row.transaction_type === "refund") return sum - row.amount_paise;
      return sum;
    }, 0);
  }, [selectedRows]);

  const handleCommit = async () => {
    if (!preview) return;
    setCommitError(null);
    if (selectedRows.length === 0) {
      setCommitError("Select at least one transaction to import.");
      return;
    }
    const originalByIndex = new Map(preview.rows.map((row) => [row.row_index, row.category_id]));
    const overrides = selectedRows
      .filter((row) => originalByIndex.get(row.row_index) !== row.category_id)
      .map((row) => ({ row_index: row.row_index, category_id: row.category_id }));

    setCommitting(true);
    try {
      const result = await api.post<ImportCommitResult>(`/imports/${preview.id}/commit`, {
        row_indexes: selectedRows.map((row) => row.row_index),
        overrides,
      });
      setSuccess(result);
      setPreview(null);
      setRows([]);
      setIncluded(new Set());
      setCommitError(null);
      void loadHistory();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setCommitError(err instanceof Error ? err.message : "Could not import these transactions.");
    } finally {
      setCommitting(false);
    }
  };

  const resetToUpload = () => {
    setPreview(null);
    setRows([]);
    setIncluded(new Set());
    setSelectedFile(null);
    setPdfPassword("");
    setUploadError(null);
    setCommitError(null);
    setSuccess(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleCancelReview = async () => {
    if (!preview) return;
    setCancelling(true);
    try {
      await api.post(`/imports/${preview.id}/cancel`);
      push("Import cancelled. Nothing was added.", "info");
      resetToUpload();
      void loadHistory();
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not cancel the import.", "error");
    } finally {
      setCancelling(false);
    }
  };

  const handleResume = async (importId: number) => {
    setResumingId(importId);
    try {
      const result = await api.get<ImportPreview>(`/imports/${importId}`);
      setPreview(result);
      setRows(result.rows);
      setIncluded(new Set(result.rows.filter((row) => !row.duplicate).map((row) => row.row_index)));
      setSuccess(null);
      setCommitError(null);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not reopen that import.", "error");
      void loadHistory();
    } finally {
      setResumingId(null);
    }
  };

  // -----------------------------------------------------------------------
  // Initial loading / error
  // -----------------------------------------------------------------------
  if (loadingInitial) {
    return (
      <div>
        <div className="skeleton h-4 w-24 rounded-full" />
        <div className="skeleton mt-3 h-9 w-80 max-w-full rounded-xl" />
        <div className="skeleton mt-3 h-4 w-96 max-w-full rounded-full" />
        <div className="mt-6 grid gap-5 lg:grid-cols-[1.5fr_1fr]">
          <div className="card h-[360px] p-6">
            <div className="skeleton h-full w-full rounded-2xl" />
          </div>
          <div className="card space-y-4 p-6">
            <div className="skeleton h-5 w-36 rounded-lg" />
            <div className="skeleton h-12 w-full rounded-2xl" />
            <div className="skeleton h-12 w-full rounded-2xl" />
            <div className="skeleton mt-4 h-12 w-full rounded-full" />
          </div>
        </div>
      </div>
    );
  }

  if (initialError) {
    return (
      <div className="card flex flex-col items-center px-6 py-14 text-center">
        <div className="grid h-14 w-14 place-items-center rounded-2xl bg-coral-soft text-coral">
          <AlertCircle size={26} />
        </div>
        <h2 className="mt-4 text-lg font-extrabold tracking-tight">Couldn&apos;t load the importer</h2>
        <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{initialError}</p>
        <button type="button" onClick={() => window.location.reload()} className="btn-primary mt-5">
          Reload page
        </button>
      </div>
    );
  }

  // -----------------------------------------------------------------------
  // Success screen
  // -----------------------------------------------------------------------
  if (success) {
    const record = success.import_record;
    return (
      <div className="mx-auto max-w-2xl">
        <div className="card animate-fade-up overflow-hidden">
          <div className="relative overflow-hidden bg-forest px-6 py-8 text-center text-white sm:px-10 sm:py-10">
            <div className="dot-grid pointer-events-none absolute inset-0 opacity-30" aria-hidden="true" />
            <div className="pointer-events-none absolute -top-16 -right-16 h-48 w-48 rounded-full bg-[#2e7b5d] opacity-60 blur-2xl" aria-hidden="true" />
            <div className="relative mx-auto grid h-16 w-16 place-items-center rounded-full bg-moss text-forest">
              <CheckCircle2 size={32} />
            </div>
            <h1 className="relative mt-5 text-[28px] leading-tight font-extrabold tracking-[-0.03em] sm:text-[34px]">
              {success.imported_count > 0 ? (
                <>
                  Statement imported, <span className="font-serif font-medium text-moss italic">nicely done.</span>
                </>
              ) : (
                <>Already up to date.</>
              )}
            </h1>
            <p className="relative mx-auto mt-2 max-w-md text-sm leading-relaxed text-white/65">
              {success.imported_count > 0
                ? `${pluralize(success.imported_count, "transaction")} from ${record.filename} ${
                    success.imported_count === 1 ? "is" : "are"
                  } now part of your ledger and sorted into categories.`
                : "Every selected transaction was already in your ledger, so nothing new was added."}
            </p>
          </div>

          <div className="grid grid-cols-3 divide-x divide-line/70 border-b border-line/70">
            <div className="px-4 py-5 text-center sm:px-6">
              <p className="eyebrow text-muted">Imported</p>
              <p className="tnum mt-2 text-2xl font-extrabold tracking-tight text-ink">
                {success.imported_count}
              </p>
            </div>
            <div className="px-4 py-5 text-center sm:px-6">
              <p className="eyebrow text-muted">Skipped</p>
              <p className="tnum mt-2 text-2xl font-extrabold tracking-tight text-ink">
                {success.skipped_count}
              </p>
            </div>
            <div className="px-4 py-5 text-center sm:px-6">
              <p className="eyebrow text-muted">Money out</p>
              <p className="tnum mt-2 text-2xl font-extrabold tracking-tight text-ink">
                {formatINR(record.total_debit_paise)}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-3 px-6 py-6 sm:flex-row sm:items-center sm:justify-center sm:px-10">
            <Link to="/transactions" className="btn-primary px-6">
              View transactions
            </Link>
            <button type="button" onClick={resetToUpload} className="btn-secondary px-6">
              <Plus size={16} />
              Import another statement
            </button>
          </div>
        </div>
      </div>
    );
  }

  // -----------------------------------------------------------------------
  // Review screen
  // -----------------------------------------------------------------------
  if (preview) {
    const label = parserLabel(preview.parser);
    const selectedCount = selectedRows.length;
    return (
      <div>
        <div className="animate-fade-up flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <button
              type="button"
              onClick={handleCancelReview}
              disabled={cancelling || committing}
              className="mb-3 inline-flex items-center gap-1.5 rounded-full py-1 text-xs font-extrabold text-muted transition-colors hover:text-ink disabled:opacity-50"
            >
              {cancelling ? <LoaderCircle size={14} className="animate-spin" /> : <ArrowLeft size={14} />}
              {cancelling ? "Cancelling…" : "Cancel import"}
            </button>
            <h1 className="text-[30px] leading-[1.05] font-extrabold tracking-[-0.04em] text-ink sm:text-[38px]">
              Review before you <span className="font-serif font-medium italic">import.</span>
            </h1>
            <p className="mt-2 text-sm text-muted">
              Nothing is saved yet. Check the rows, tweak any category, and uncheck anything you don&apos;t want.
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-[#e9d29c] bg-[#fff3d6] px-3.5 py-2 text-xs font-extrabold text-[#6d5215] sm:self-auto">
            <Clock size={14} />
            Step 2 of 2 · Needs your review
          </span>
        </div>

        {/* Import summary */}
        <div className="card animate-fade-up mt-6 p-5 sm:p-6">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-start gap-3.5">
              <span
                className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${
                  preview.file_type === "pdf"
                    ? "bg-coral-soft text-coral"
                    : "bg-forest-50 text-forest"
                }`}
              >
                <FileTypeIcon type={preview.file_type} />
              </span>
              <div className="min-w-0">
                <p className="truncate text-base font-extrabold tracking-tight text-ink">
                  {preview.filename}
                </p>
                <p className="mt-1 text-xs font-semibold text-muted">
                  {[preview.bank_name, preview.account_name, label].filter(Boolean).join(" · ")}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4 sm:gap-8">
              <div>
                <p className="eyebrow text-muted">Found</p>
                <p className="tnum mt-1.5 text-xl font-extrabold tracking-tight text-ink">
                  {pluralize(rows.length, "row")}
                </p>
              </div>
              <div>
                <p className="eyebrow text-muted">Money out</p>
                <p className="tnum mt-1.5 text-xl font-extrabold tracking-tight text-ink">
                  {formatINR(rows.filter((row) => row.direction === "debit").reduce((sum, row) => sum + row.amount_paise, 0))}
                </p>
              </div>
              <div>
                <p className="eyebrow text-muted">Money in</p>
                <p className="tnum mt-1.5 text-xl font-extrabold tracking-tight text-forest-600">
                  {formatINR(rows.filter((row) => row.direction === "credit").reduce((sum, row) => sum + row.amount_paise, 0))}
                </p>
              </div>
            </div>
          </div>

          {preview.duplicate_count > 0 && (
            <div className="mt-5 flex items-start gap-2.5 rounded-2xl border border-[#f0dfb5] bg-[#fff8e6] px-4 py-3 text-xs leading-relaxed font-semibold text-[#6d5215]">
              <AlertCircle size={15} className="mt-0.5 shrink-0" />
              <span>
                {preview.duplicate_count === 1
                  ? "1 row is already in your ledger."
                  : `${preview.duplicate_count} rows are already in your ledger.`}{" "}
                They&apos;re unchecked by default and won&apos;t be imported again.
              </span>
            </div>
          )}

          {preview.file_type === "pdf" && (
            <div className="mt-4 flex items-start gap-2.5 rounded-2xl bg-ink/[0.035] px-4 py-3 text-xs leading-relaxed text-muted">
              <ShieldCheck size={15} className="mt-0.5 shrink-0" />
              PDF statements vary by bank. Give every row a quick glance — especially dates and debit/credit direction.
            </div>
          )}
        </div>

        {/* Preview table */}
        <div className="card animate-fade-up mt-5 overflow-hidden" style={{ animationDelay: "60ms" }}>
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left">
              <thead>
                <tr className="border-b border-line bg-canvas/60 text-[10px] font-extrabold tracking-[0.14em] text-muted uppercase">
                  <th className="w-12 px-5 py-3.5">
                    <input
                      type="checkbox"
                      aria-label="Select all new transactions"
                      checked={allSelected}
                      onChange={toggleAll}
                      disabled={selectableRows.length === 0 || committing}
                      className="h-4 w-4 rounded border-line accent-[#143D2B]"
                    />
                  </th>
                  <th className="w-[104px] px-2 py-3.5">Date</th>
                  <th className="px-3 py-3.5">Merchant &amp; narration</th>
                  <th className="w-[196px] px-3 py-3.5">Category</th>
                  <th className="w-[136px] px-5 py-3.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const isChecked = included.has(row.row_index);
                  const isCredit = row.direction === "credit";
                  const typeLabel =
                    row.is_excluded
                      ? "Excluded"
                      : row.transaction_type === "expense"
                        ? "Expense"
                        : row.transaction_type === "income"
                          ? "Income"
                          : row.transaction_type === "refund"
                            ? "Refund"
                            : "Transfer";
                  return (
                    <tr
                      key={row.row_index}
                      className={`border-b border-line/60 transition-colors last:border-0 ${
                        row.duplicate
                          ? "bg-canvas/35"
                          : isChecked
                            ? "bg-paper hover:bg-canvas/40"
                            : "bg-canvas/20 hover:bg-canvas/40"
                      }`}
                    >
                      <td className="px-5 py-3.5 align-middle">
                        <input
                          type="checkbox"
                          aria-label={`Include transaction ${row.merchant} ${formatINR(row.amount_paise)}`}
                          checked={isChecked}
                          disabled={row.duplicate || committing}
                          onChange={(event) => toggleRow(row.row_index, event.target.checked)}
                          className="h-4 w-4 rounded border-line accent-[#143D2B] disabled:cursor-not-allowed disabled:opacity-50"
                        />
                      </td>
                      <td className="px-2 py-3.5 align-middle">
                        <span className="text-xs font-bold whitespace-nowrap text-ink-soft">
                          {formatDate(row.date)}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 align-middle">
                        <div className="flex items-center gap-2">
                          <span className={`text-sm font-bold ${row.duplicate ? "text-muted" : "text-ink"}`}>
                            {row.merchant}
                          </span>
                          {row.duplicate && (
                            <span className="shrink-0 rounded-full bg-[#fff3d6] px-2 py-0.5 text-[10px] font-extrabold text-[#7a5a14]">
                              Already imported
                            </span>
                          )}
                        </div>
                        <p
                          className={`mt-0.5 max-w-[360px] truncate text-[11px] ${row.duplicate ? "text-muted/70" : "text-muted"}`}
                          title={row.description_raw}
                        >
                          {row.description_clean}
                        </p>
                      </td>
                      <td className="px-3 py-3.5 align-middle">
                        <select
                          aria-label={`Category for ${row.merchant}`}
                          value={row.category_id}
                          disabled={row.duplicate || committing}
                          onChange={(event) => updateRowCategory(row.row_index, Number(event.target.value))}
                          className="field w-full py-2 pr-7 pl-3 text-xs font-bold disabled:bg-canvas disabled:text-muted"
                        >
                          {categories.map((category) => (
                            <option key={category.id} value={category.id}>
                              {category.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-5 py-3.5 text-right align-middle">
                        <span
                          className={`tnum block text-sm font-extrabold ${
                            !isChecked
                              ? "text-muted line-through"
                              : isCredit
                                ? "text-forest-600"
                                : "text-ink"
                          }`}
                        >
                          {isCredit ? "+" : "−"}
                          {formatINR(row.amount_paise)}
                        </span>
                        <span className="mt-0.5 block text-[10px] font-bold tracking-wide text-muted uppercase">
                          {typeLabel}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line/70 bg-canvas/40 px-5 py-3.5">
            <button
              type="button"
              onClick={toggleAll}
              disabled={selectableRows.length === 0 || committing}
              className="text-xs font-extrabold text-forest underline-offset-4 hover:underline disabled:opacity-50"
            >
              {allSelected ? "Unselect all" : "Select all new transactions"}
            </button>
            <p className="text-xs font-semibold text-muted">
              {pluralize(rows.length, "row")} found · {selectableRows.length} new
              {preview.duplicate_count > 0 ? ` · ${preview.duplicate_count} already imported` : ""}
            </p>
          </div>
        </div>

        {commitError && (
          <div
            role="alert"
            className="mt-4 rounded-2xl border border-coral/20 bg-coral-soft px-4 py-3 text-sm font-semibold text-[#9f3d26]"
          >
            {commitError}
          </div>
        )}

        {/* Sticky confirm bar */}
        <div className="sticky bottom-4 z-20 mt-5">
          <div className="flex flex-col gap-3 rounded-[24px] border border-line bg-paper/95 px-4 py-3.5 shadow-float backdrop-blur-md sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-ink">
                {selectedCount === 0
                  ? "No transactions selected"
                  : `${selectedCount} of ${rows.length} selected`}
              </p>
              <p className="mt-0.5 text-xs font-semibold text-muted">
                {selectedCount > 0
                  ? `Estimated outflow ${formatINR(Math.max(selectedOutflow, 0))} · you can edit everything later`
                  : "Tick the rows you want to add to your ledger."}
              </p>
            </div>
            <div className="flex shrink-0 items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleCancelReview}
                disabled={committing || cancelling}
                className="btn-ghost px-4 py-2.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCommit}
                disabled={committing || cancelling || selectedCount === 0}
                className="btn-primary px-5 py-2.5 text-[13px]"
              >
                {committing && <LoaderCircle size={15} className="animate-spin" />}
                {committing
                  ? "Importing…"
                  : `Import ${pluralize(selectedCount, "transaction")}`}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // -----------------------------------------------------------------------
  // Upload screen
  // -----------------------------------------------------------------------
  return (
    <div>
      <div className="animate-fade-up">
        <p className="eyebrow text-forest-500">Import statement</p>
        <h1 className="mt-2 text-[30px] leading-[1.05] font-extrabold tracking-[-0.04em] text-ink sm:text-[38px]">
          Drop in a statement. <span className="font-serif font-medium italic">Get clarity back.</span>
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
          Upload a bank statement and Paisa turns every row into a clean, categorised transaction —
          Zepto runs become groceries, Zomato nights become dining, and transfers stay out of your spending.
        </p>
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        {/* Dropzone */}
        <div className="card animate-fade-up p-5 sm:p-6" style={{ animationDelay: "40ms" }}>
          <input
            ref={fileInputRef}
            id="statement-file"
            type="file"
            accept=".csv,.xlsx,.pdf,text/csv,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(event) => {
              handleFile(event.target.files?.[0] ?? null);
              event.target.value = "";
            }}
          />
          <label
            htmlFor="statement-file"
            onDragOver={(event) => {
              event.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={(event) => {
              event.preventDefault();
              setDragOver(false);
            }}
            onDrop={handleDrop}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-3xl border-2 border-dashed px-5 py-11 text-center transition-all duration-200 sm:py-14 ${
              dragOver
                ? "border-forest bg-forest-50 scale-[1.005]"
                : "border-line bg-canvas/40 hover:border-forest/35 hover:bg-forest-50/50"
            }`}
          >
            <span
              className={`grid h-16 w-16 place-items-center rounded-2xl transition-colors ${
                dragOver ? "bg-forest text-moss" : "bg-moss text-forest"
              }`}
            >
              <UploadCloud size={30} />
            </span>
            <span className="mt-5 text-lg font-extrabold tracking-[-0.02em] text-ink">
              {dragOver ? "Release to add your statement" : "Drop your bank statement here"}
            </span>
            <span className="mt-1.5 text-sm text-muted">
              or <span className="font-bold text-forest underline decoration-forest/30 underline-offset-4">browse files</span>{" "}
              from your computer
            </span>
            <span className="mt-5 flex flex-wrap items-center justify-center gap-2">
              {["CSV", "XLSX", "PDF"].map((format) => (
                <span
                  key={format}
                  className="rounded-full border border-line bg-paper px-3 py-1 text-[11px] font-extrabold tracking-wide text-ink-soft"
                >
                  {format}
                </span>
              ))}
              <span className="px-1 text-[11px] font-semibold text-muted">up to 10 MB</span>
            </span>
          </label>

          {selectedFile && (
            <div className="animate-fade-up mt-4 flex items-center gap-3 rounded-2xl border border-forest/15 bg-forest-50/70 px-4 py-3.5">
              <span
                className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${
                  extensionOf(selectedFile.name) === "pdf"
                    ? "bg-coral-soft text-coral"
                    : "bg-paper text-forest"
                }`}
              >
                <FileTypeIcon type={extensionOf(selectedFile.name)} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-extrabold text-ink">{selectedFile.name}</p>
                <p className="mt-0.5 text-xs font-semibold text-muted">
                  {formatBytes(selectedFile.size)} · {extensionOf(selectedFile.name).toUpperCase()} statement
                </p>
              </div>
              <button
                type="button"
                onClick={clearSelectedFile}
                disabled={uploading}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-white hover:text-ink disabled:opacity-40"
                aria-label="Remove selected file"
              >
                <X size={17} />
              </button>
            </div>
          )}

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {[
              { title: "1 · Upload", copy: "CSV, Excel or PDF — scans use in-browser OCR." },
              { title: "2 · Review", copy: "Check each row before it's saved." },
              { title: "3 · Understand", copy: "See categories and split big bills." },
            ].map((step) => (
              <div key={step.title} className="rounded-2xl bg-canvas/50 px-4 py-3">
                <p className="text-xs font-extrabold text-ink">{step.title}</p>
                <p className="mt-1 text-[11px] leading-relaxed font-semibold text-muted">{step.copy}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Settings */}
        <div className="card animate-fade-up flex flex-col p-5 sm:p-6" style={{ animationDelay: "80ms" }}>
          <p className="eyebrow text-muted">Import settings</p>
          <h2 className="mt-1.5 text-lg font-extrabold tracking-[-0.02em] text-ink">
            Where should it go?
          </h2>

          <div className="mt-4">
            {accounts && accounts.length > 0 && (
              <>
                <label htmlFor="import-account" className="field-label">
                  Bank account
                </label>
                <select
                  id="import-account"
                  className="field appearance-none py-3 pr-8"
                  value={selectedAccountId ?? ""}
                  onChange={(event) => setSelectedAccountId(Number(event.target.value))}
                  disabled={uploading || addingAccount}
                >
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name} — {account.bank_name}
                      {account.account_last4 ? ` ••${account.account_last4}` : ""}
                    </option>
                  ))}
                </select>
              </>
            )}

            {!addingAccount && accounts && accounts.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setAddingAccount(true);
                  setAccountError(null);
                }}
                disabled={uploading}
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-extrabold text-forest transition-colors hover:bg-forest-50 disabled:opacity-50"
              >
                <Plus size={14} />
                Add another account
              </button>
            )}

            {addingAccount && (
              <div
                className={`rounded-2xl border border-line bg-canvas/40 p-4 ${
                  accounts && accounts.length > 0 ? "mt-3" : ""
                }`}
              >
                {(!accounts || accounts.length === 0) && (
                  <p className="mb-3 text-xs leading-relaxed font-semibold text-muted">
                    Add the bank account this statement belongs to. You only need to do this once.
                  </p>
                )}
                <div className="space-y-3">
                  <div>
                    <label htmlFor="account-name" className="field-label">
                      Account name
                    </label>
                    <input
                      id="account-name"
                      type="text"
                      className="field py-2.5"
                      placeholder="e.g. HDFC Savings"
                      value={accountForm.name}
                      onChange={(event) =>
                        setAccountForm((form) => ({ ...form, name: event.target.value }))
                      }
                      maxLength={120}
                      disabled={accountSaving}
                    />
                  </div>
                  <div className="grid grid-cols-[1fr_104px] gap-3">
                    <div>
                      <label htmlFor="account-bank" className="field-label">
                        Bank name
                      </label>
                      <input
                        id="account-bank"
                        type="text"
                        className="field py-2.5"
                        placeholder="e.g. HDFC Bank"
                        value={accountForm.bank_name}
                        onChange={(event) =>
                          setAccountForm((form) => ({ ...form, bank_name: event.target.value }))
                        }
                        maxLength={120}
                        disabled={accountSaving}
                      />
                    </div>
                    <div>
                      <label htmlFor="account-last4" className="field-label">
                        Last 4 <span className="font-semibold normal-case">(optional)</span>
                      </label>
                      <input
                        id="account-last4"
                        type="text"
                        inputMode="numeric"
                        className="field tnum py-2.5 px-3"
                        placeholder="4821"
                        value={accountForm.account_last4}
                        onChange={(event) =>
                          setAccountForm((form) => ({
                            ...form,
                            account_last4: event.target.value.replace(/\D/g, "").slice(0, 4),
                          }))
                        }
                        maxLength={4}
                        disabled={accountSaving}
                      />
                    </div>
                  </div>
                </div>
                {accountError && (
                  <p role="alert" className="mt-3 text-xs leading-relaxed font-bold text-coral">
                    {accountError}
                  </p>
                )}
                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAddAccount}
                    disabled={accountSaving}
                    className="btn-primary px-4 py-2.5 text-xs"
                  >
                    {accountSaving && <LoaderCircle size={14} className="animate-spin" />}
                    {accountSaving ? "Adding…" : "Add account"}
                  </button>
                  {accounts && accounts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setAddingAccount(false);
                        setAccountError(null);
                        setAccountForm(EMPTY_ACCOUNT_FORM);
                      }}
                      disabled={accountSaving}
                      className="btn-ghost px-3 py-2.5 text-xs"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {selectedFile && fileExt === "pdf" && (
            <div className="mt-5">
              <label htmlFor="pdf-password" className="field-label">
                PDF password <span className="font-semibold normal-case">(only if protected)</span>
              </label>
              <div className="relative">
                <Lock
                  size={15}
                  className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted"
                />
                <input
                  id="pdf-password"
                  type="password"
                  className="field py-2.5 pr-4 pl-10"
                  placeholder="Statement password"
                  value={pdfPassword}
                  onChange={(event) => setPdfPassword(event.target.value)}
                  autoComplete="off"
                  disabled={uploading}
                />
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed font-semibold text-muted">
                Used only to unlock this file. It&apos;s never saved or logged.
              </p>
            </div>
          )}

          {uploadError && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-2xl border border-coral/20 bg-coral-soft px-4 py-3 text-sm font-semibold leading-snug text-[#9f3d26]"
            >
              <AlertCircle size={17} className="mt-0.5 shrink-0" />
              <span>{uploadError}</span>
            </div>
          )}

          <div className="mt-5 space-y-3">
            <button
              type="button"
              onClick={handleUpload}
              disabled={!selectedFile || uploading || !selectedAccount }
              className="btn-primary w-full py-3.5"
            >
              {uploading ? (
                <>
                  <LoaderCircle size={17} className="animate-spin" />
                  {uploadStatus ?? "Reading your statement…"}
                </>
              ) : (
                <>
                  <UploadCloud size={17} />
                  Upload &amp; preview
                </>
              )}
            </button>
            {!selectedFile && (
              <p className="text-center text-[11px] font-semibold text-muted">
                Choose a file above to enable upload.
              </p>
            )}
          </div>

          <div className="mt-6 border-t border-line/70 pt-4">
            <a
              href={sampleHref}
              download="paisa-sample-statement.csv"
              className="flex items-center justify-between gap-3 rounded-2xl bg-canvas/60 px-4 py-3 text-xs font-extrabold text-ink transition-colors hover:bg-canvas"
            >
              <span className="flex items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-paper text-forest">
                  <Download size={15} />
                </span>
                Download a sample CSV statement
              </span>
              <span className="text-muted">Try it out</span>
            </a>
            <div className="mt-4 flex items-start gap-2.5 text-[11px] leading-relaxed font-semibold text-muted">
              <ShieldCheck size={15} className="mt-0.5 shrink-0 text-forest-500" />
              <span>
                CSV and Excel are the most reliable. PDF parsing is best-effort and always needs your
                review. Your files stay on this machine.
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Import history */}
      <section className="card animate-fade-up mt-6 overflow-hidden" style={{ animationDelay: "120ms" }}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 pb-4 sm:px-6 sm:pt-6">
          <div>
            <h2 className="text-lg font-extrabold tracking-[-0.02em] text-ink">Import history</h2>
            <p className="mt-0.5 text-xs text-muted">Every statement you&apos;ve brought in, with its status.</p>
          </div>
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-forest-50 text-forest">
            <History size={17} />
          </span>
        </div>

        {history === null ? (
          <div className="space-y-1 border-t border-line/70 px-5 py-4 sm:px-6">
            {[0, 1, 2].map((item) => (
              <div key={item} className="flex items-center gap-3 py-3">
                <div className="skeleton h-10 w-10 rounded-xl" />
                <div className="flex-1 space-y-2">
                  <div className="skeleton h-3.5 w-48 rounded-full" />
                  <div className="skeleton h-3 w-32 rounded-full" />
                </div>
                <div className="skeleton h-6 w-24 rounded-full" />
              </div>
            ))}
          </div>
        ) : history.length === 0 ? (
          <div className="border-t border-line/70">
            <EmptyState
              compact
              icon={<History size={24} />}
              title="No statements imported yet"
              description="Your first upload will appear here with its status and how many transactions it added."
            />
          </div>
        ) : (
          <div className="border-t border-line/70">
            {history.map((record) => {
              const meta = statusMeta(record.status);
              const StatusIcon = meta.icon;
              return (
                <div
                  key={record.id}
                  className="flex flex-col gap-3 border-b border-line/60 px-5 py-4 last:border-0 sm:flex-row sm:items-center sm:px-6"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span
                      className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
                        record.file_type === "pdf"
                          ? "bg-coral-soft text-coral"
                          : "bg-forest-50 text-forest"
                      }`}
                    >
                      <FileTypeIcon type={record.file_type} />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-ink">{record.filename}</p>
                      <p className="mt-0.5 truncate text-[11px] font-semibold text-muted">
                        {record.account_name} · {formatTimestamp(record.created_at)}
                        {record.status === "completed"
                          ? ` · ${pluralize(record.imported_count, "transaction")} imported${
                              record.skipped_count ? `, ${record.skipped_count} skipped` : ""
                            }`
                          : record.status === "review"
                            ? ` · ${pluralize(record.row_count, "row")} ready to review`
                            : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5 sm:justify-end">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-extrabold ${meta.classes}`}
                    >
                      <StatusIcon size={13} />
                      {meta.label}
                    </span>
                    {record.status === "review" && (
                      <button
                        type="button"
                        onClick={() => void handleResume(record.id)}
                        disabled={resumingId === record.id}
                        className="btn-secondary px-3.5 py-2 text-xs"
                      >
                        {resumingId === record.id && (
                          <LoaderCircle size={13} className="animate-spin" />
                        )}
                        {resumingId === record.id ? "Opening…" : "Resume review"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
