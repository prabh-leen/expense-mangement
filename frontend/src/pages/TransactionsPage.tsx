import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ChevronRight,
  CircleAlert,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  UsersRound,
  X,
} from "lucide-react";
import { AddTransactionModal } from "../components/AddTransactionModal";
import { CategoryBadge } from "../components/CategoryBadge";
import { EmptyState, MerchantAvatar } from "../components/EmptyState";
import { MonthPicker } from "../components/MonthPicker";
import { SplitDialog, type SplitTarget } from "../components/SplitDialog";
import { TransactionDetailModal } from "../components/TransactionDetailModal";
import { useToast } from "../context/ToastContext";
import { api } from "../lib/api";
import {
  currentMonthKey,
  dateGroupLabel,
  formatINR,
  monthLabel,
  pluralize,
  TRANSACTION_TYPE_LABELS,
} from "../lib/format";
import type { Category, Transaction, TransactionList } from "../lib/types";

export function TransactionsPage() {
  const { push } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const month = searchParams.get("month") || currentMonthKey();
  const typeFilter = searchParams.get("type") || "all";
  const categoryFilter = searchParams.get("category") || "all";
  const needsCategory = searchParams.get("needs_category") === "1";

  const [categories, setCategories] = useState<Category[]>([]);
  const [data, setData] = useState<TransactionList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);
  const [selectedTxn, setSelectedTxn] = useState<Transaction | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [splitTarget, setSplitTarget] = useState<SplitTarget | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get<Category[]>("/categories")
      .then((rows) => {
        if (!cancelled) setCategories(rows);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === "all") next.delete(key);
    else next.set(key, value);
    setSearchParams(next, { replace: true });
  };

  const clearFilters = () => {
    setSearchParams(new URLSearchParams(), { replace: true });
    setSearchInput("");
    setSearch("");
  };

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams();
      params.set("month", month);
      params.set("limit", "500");
      if (typeFilter !== "all") params.set("type", typeFilter);
      if (categoryFilter !== "all") params.set("category_id", categoryFilter);
      if (needsCategory) params.set("needs_category", "true");
      if (search) params.set("search", search);
      try {
        const result = await api.get<TransactionList>(`/transactions?${params.toString()}`, signal);
        if (!signal?.aborted) setData(result);
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Could not load transactions.");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [month, typeFilter, categoryFilter, needsCategory, search],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, refreshTick]);

  const refresh = () => setRefreshTick((tick) => tick + 1);

  const groups = useMemo(() => {
    const map = new Map<string, Transaction[]>();
    for (const txn of data?.items ?? []) {
      const list = map.get(txn.date);
      if (list) list.push(txn);
      else map.set(txn.date, [txn]);
    }
    return Array.from(map.entries()).map(([date, items]) => {
      const spent = items.reduce((sum, txn) => {
        if (txn.is_excluded || txn.transaction_type === "transfer") return sum;
        if (txn.transaction_type === "expense") {
          return sum + txn.amount_paise - (txn.split?.others_total_paise ?? 0);
        }
        if (txn.transaction_type === "refund") return sum - txn.amount_paise;
        return sum;
      }, 0);
      return { date, items, spent };
    });
  }, [data]);

  const months = useMemo(() => {
    const set = new Set<string>(data?.months ?? [currentMonthKey()]);
    set.add(month);
    set.add(currentMonthKey());
    return Array.from(set).sort().reverse();
  }, [data, month]);

  const hasActiveFilters =
    typeFilter !== "all" ||
    categoryFilter !== "all" ||
    needsCategory ||
    Boolean(searchInput.trim()) ||
    month !== currentMonthKey();

  const handleUpdated = () => {
    setSelectedTxn(null);
    push("Transaction updated.", "success");
    refresh();
  };

  const handleDeleted = () => {
    setSelectedTxn(null);
    push("Transaction deleted.", "success");
    refresh();
  };

  const handleCreated = () => {
    setAddOpen(false);
    push("Transaction added.", "success");
    refresh();
  };

  const handleStartSplit = (txn: Transaction) => {
    setSelectedTxn(null);
    setSplitTarget({
      transactionId: txn.id,
      merchant: txn.merchant,
      amountPaise: txn.amount_paise,
      date: txn.date,
    });
  };

  const handleSplitSaved = () => {
    setSplitTarget(null);
    push("Bill split created. Only your share counts as spending.", "success");
    refresh();
  };

  return (
    <div>
      <div className="animate-fade-up flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow text-forest-500">Transactions</p>
          <h1 className="mt-2 text-[30px] leading-[1.05] font-extrabold tracking-[-0.04em] text-ink sm:text-[38px]">
            Every rupee, <span className="font-serif font-medium italic">accounted for.</span>
          </h1>
          <p className="mt-2 text-sm text-muted">
            Search, recategorise and split anything that moved through your accounts.
          </p>
        </div>
        <button type="button" onClick={() => setAddOpen(true)} className="btn-primary shrink-0 self-start sm:self-auto">
          <Plus size={17} />
          Add transaction
        </button>
      </div>

      {/* Filter bar */}
      <div className="card animate-fade-up mt-6 flex flex-wrap items-center gap-2.5 p-3 sm:gap-3 sm:p-3.5">
        <div className="relative min-w-[200px] flex-1">
          <Search
            size={17}
            className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search merchant or narration…"
            aria-label="Search transactions"
            className="field py-2.5 pr-4 pl-11"
          />
        </div>

        <MonthPicker months={months} value={month} onChange={(next) => updateParam("month", next)} />

        <select
          aria-label="Filter by transaction type"
          value={typeFilter}
          onChange={(event) => updateParam("type", event.target.value)}
          className="field w-auto py-2.5 pr-8 text-sm font-bold"
        >
          <option value="all">All types</option>
          <option value="expense">Expenses</option>
          <option value="income">Income</option>
          <option value="refund">Refunds</option>
          <option value="transfer">Transfers</option>
        </select>

        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(event) => updateParam("category", event.target.value)}
          className="field w-auto max-w-[190px] py-2.5 pr-8 text-sm font-bold"
        >
          <option value="all">All categories</option>
          {categories.map((category) => (
            <option key={category.id} value={String(category.id)}>
              {category.name}
            </option>
          ))}
        </select>

        <button
          type="button"
          aria-pressed={needsCategory}
          onClick={() => updateParam("needs_category", needsCategory ? "" : "1")}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2.5 text-xs font-extrabold transition-colors ${
            needsCategory
              ? "border-[#e9d29c] bg-[#fff3d6] text-[#6d5215]"
              : "border-line bg-paper text-ink-soft hover:border-ink/20 hover:bg-canvas"
          }`}
        >
          <CircleAlert size={14} />
          Needs category
        </button>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-2.5 text-xs font-extrabold text-muted transition-colors hover:bg-ink/5 hover:text-ink"
          >
            <X size={14} />
            Clear filters
          </button>
        )}
      </div>

      <div className="mt-5 flex items-center justify-between gap-3">
        <p className="text-xs font-bold text-muted">
          {data
            ? data.total === 0
              ? `No transactions found in ${monthLabel(month)}`
              : `${pluralize(data.total, "transaction")} · ${monthLabel(month)}`
            : "Loading transactions…"}
        </p>
        {loading && data && (
          <span className="inline-flex items-center gap-2 text-xs font-bold text-muted">
            <RefreshCw size={13} className="animate-spin" />
            Updating…
          </span>
        )}
      </div>

      {loading && !data && (
        <div className="card mt-3 space-y-1 p-4 sm:p-5">
          {[0, 1, 2, 3, 4, 5].map((item) => (
            <div key={item} className="flex items-center gap-3 py-3">
              <div className="skeleton h-11 w-11 rounded-2xl" />
              <div className="flex-1 space-y-2">
                <div className="skeleton h-3.5 w-40 rounded-full" />
                <div className="skeleton h-3 w-56 rounded-full" />
              </div>
              <div className="skeleton h-4 w-20 rounded-full" />
            </div>
          ))}
        </div>
      )}

      {error && !data && (
        <div className="card mt-3 flex flex-col items-center px-6 py-14 text-center">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-coral-soft text-coral">
            <AlertCircle size={26} />
          </div>
          <h2 className="mt-4 text-lg font-extrabold tracking-tight">Couldn&apos;t load transactions</h2>
          <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{error}</p>
          <button type="button" onClick={refresh} className="btn-primary mt-5">
            <RefreshCw size={15} />
            Try again
          </button>
        </div>
      )}

      {error && data && (
        <div className="mt-3 flex flex-col items-start justify-between gap-3 rounded-2xl border border-coral/20 bg-coral-soft px-4 py-3 text-sm font-semibold text-[#9f3d26] sm:flex-row sm:items-center">
          <span>{error}</span>
          <button
            type="button"
            onClick={refresh}
            className="shrink-0 rounded-full bg-white/70 px-3.5 py-1.5 text-xs font-extrabold"
          >
            Retry
          </button>
        </div>
      )}

      {data && data.items.length === 0 && !loading && (
        <div className="card mt-3">
          {hasActiveFilters ? (
            <EmptyState
              icon={<Search size={24} />}
              title="No transactions match these filters"
              description="Try a different month, category or search term — or clear the filters to see everything."
              action={
                <button type="button" onClick={clearFilters} className="btn-secondary px-4 py-2.5 text-xs">
                  <X size={14} />
                  Clear filters
                </button>
              }
            />
          ) : (
            <EmptyState
              icon={<ReceiptText size={24} />}
              title={`Nothing recorded in ${monthLabel(month)}`}
              description="Import a bank statement to bring in your spending automatically, or add a cash expense by hand."
              action={
                <>
                  <Link to="/import" className="btn-primary px-4 py-2.5 text-xs">
                    Import a statement
                  </Link>
                  <button
                    type="button"
                    onClick={() => setAddOpen(true)}
                    className="btn-secondary px-4 py-2.5 text-xs"
                  >
                    <Plus size={14} />
                    Add transaction
                  </button>
                </>
              }
            />
          )}
        </div>
      )}

      {data && data.items.length > 0 && (
        <div className={`mt-3 space-y-6 transition-opacity ${loading ? "opacity-60" : "opacity-100"}`}>
          {groups.map((group) => (
            <div key={group.date}>
              <div className="mb-2 flex items-center justify-between gap-3 px-1">
                <h2 className="text-xs font-extrabold tracking-wide text-ink-soft">
                  {dateGroupLabel(group.date)}
                </h2>
                {group.spent > 0 && (
                  <span className="tnum text-[11px] font-bold text-muted">
                    Spent {formatINR(group.spent)}
                  </span>
                )}
              </div>

              <div className="card overflow-hidden">
                {group.items.map((txn) => {
                  const isCredit = txn.direction === "credit";
                  const amountClass = txn.is_excluded
                    ? "text-muted line-through"
                    : isCredit
                      ? "text-forest-600"
                      : "text-ink";
                  return (
                    <button
                      key={txn.id}
                      type="button"
                      onClick={() => setSelectedTxn(txn)}
                      className="flex w-full items-center gap-3 border-b border-line/60 px-4 py-3.5 text-left transition-colors last:border-0 hover:bg-canvas/60 sm:px-5"
                    >
                      <MerchantAvatar name={txn.merchant} color={txn.category.color} size="md" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-sm font-bold text-ink sm:text-[15px]">
                            {txn.merchant}
                          </span>
                          {txn.split && (
                            <span className="hidden shrink-0 items-center gap-1 rounded-full bg-[#f0ecfa] px-2 py-0.5 text-[10px] font-extrabold text-[#5b43a0] sm:inline-flex">
                              <UsersRound size={11} />
                              Split
                            </span>
                          )}
                          {txn.is_excluded && (
                            <span className="hidden shrink-0 rounded-full bg-ink/[0.06] px-2 py-0.5 text-[10px] font-extrabold text-ink-soft sm:inline-flex">
                              Excluded
                            </span>
                          )}
                        </span>
                        <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                          <CategoryBadge name={txn.category.name} color={txn.category.color} />
                          <span className="hidden max-w-[360px] truncate text-xs text-muted lg:inline">
                            {txn.description_clean}
                          </span>
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className={`tnum block text-sm font-extrabold sm:text-[15px] ${amountClass}`}>
                          {isCredit ? "+" : "−"}
                          {formatINR(txn.amount_paise)}
                        </span>
                        <span className="mt-1 block text-[11px] font-semibold text-muted">
                          {txn.is_excluded
                            ? "Excluded"
                            : TRANSACTION_TYPE_LABELS[txn.transaction_type]}
                        </span>
                      </span>
                      <ChevronRight size={16} className="hidden shrink-0 text-muted/50 sm:block" />
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <TransactionDetailModal
        transaction={selectedTxn}
        open={Boolean(selectedTxn)}
        categories={categories}
        onClose={() => setSelectedTxn(null)}
        onUpdated={handleUpdated}
        onDeleted={handleDeleted}
        onSplit={handleStartSplit}
      />

      <AddTransactionModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        categories={categories}
        defaultMonth={month}
        onCreated={handleCreated}
      />

      <SplitDialog
        open={Boolean(splitTarget)}
        target={splitTarget}
        onClose={() => setSplitTarget(null)}
        onSaved={handleSplitSaved}
      />
    </div>
  );
}
