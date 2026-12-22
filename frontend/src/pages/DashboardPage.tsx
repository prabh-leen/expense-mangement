import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowRight,
  ChevronRight,
  PiggyBank,
  ReceiptText,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  UsersRound,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AddTransactionModal } from "../components/AddTransactionModal";
import { EmptyState, MerchantAvatar } from "../components/EmptyState";
import { MonthPicker } from "../components/MonthPicker";
import { TransactionDetailModal } from "../components/TransactionDetailModal";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { api } from "../lib/api";
import {
  currentMonthKey,
  dateGroupLabel,
  formatCompactINR,
  formatDayShort,
  formatINR,
  monthLabel,
  monthLabelShort,
  pluralize,
} from "../lib/format";
import type { Category, Dashboard, Transaction } from "../lib/types";

const PIE_FALLBACK = ["#1B5A40", "#EE6A4B", "#D7F26B", "#3B82F6", "#8B5CF6", "#EAB308"];

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function StatSkeleton() {
  return (
    <div className="card p-5 sm:p-6">
      <div className="flex items-center justify-between">
        <div className="skeleton h-3 w-24 rounded-full" />
        <div className="skeleton h-9 w-9 rounded-xl" />
      </div>
      <div className="skeleton mt-6 h-8 w-36 rounded-xl" />
      <div className="skeleton mt-4 h-3 w-32 rounded-full" />
    </div>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const { push } = useToast();
  const [month, setMonth] = useState(currentMonthKey());
  const [data, setData] = useState<Dashboard | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedTxn, setSelectedTxn] = useState<Transaction | null>(null);
  const [addOpen, setAddOpen] = useState(false);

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

  const loadDashboard = useCallback(
    async (signal?: AbortSignal, soft = false) => {
      if (!soft) {
        setLoading(true);
        setData(null);
      }
      setError(null);
      try {
        const dashboard = await api.get<Dashboard>(
          `/dashboard?month=${encodeURIComponent(month)}`,
          signal,
        );
        if (!signal?.aborted) setData(dashboard);
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Could not load your dashboard.");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [month],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadDashboard(controller.signal);
    return () => controller.abort();
  }, [loadDashboard]);

  const refresh = useCallback(async () => {
    await loadDashboard(undefined, true);
  }, [loadDashboard]);

  const pieData = useMemo(
    () =>
      (data?.categories ?? []).map((category, index) => ({
        name: category.name,
        value: category.amount_paise,
        color: category.color || PIE_FALLBACK[index % PIE_FALLBACK.length],
        percentage: category.percentage,
      })),
    [data],
  );

  const dailyMax = useMemo(
    () => Math.max(0, ...(data?.daily ?? []).map((day) => day.amount_paise)),
    [data],
  );
  const topMerchantAmount = data?.merchants[0]?.amount_paise ?? 0;

  const summary = data?.summary;
  const previous = data?.previous;
  const spendDelta =
    data && previous && previous.total_spent_paise > 0
      ? Math.round(
          ((data.summary.total_spent_paise - previous.total_spent_paise) /
            previous.total_spent_paise) *
            100,
        )
      : null;
  const savingsRate =
    summary && summary.total_income_paise > 0
      ? Math.round((summary.net_paise / summary.total_income_paise) * 100)
      : null;

  const handleUpdated = () => {
    setSelectedTxn(null);
    push("Transaction updated.", "success");
    void refresh();
  };

  const handleDeleted = () => {
    setSelectedTxn(null);
    push("Transaction deleted.", "success");
    void refresh();
  };

  const handleCreated = () => {
    setAddOpen(false);
    push("Transaction added.", "success");
    void refresh();
  };

  const firstName = user?.name?.split(" ")[0] ?? "there";
  const dailyInterval = Math.max(0, Math.ceil((data?.daily.length ?? 1) / 7) - 1);
  const months = data?.months ?? [month];

  return (
    <div>
      <div className="animate-fade-up flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow text-forest-500">
            {greeting()}, {firstName}
          </p>
          <h1 className="mt-2 text-[30px] leading-[1.05] font-extrabold tracking-[-0.04em] text-ink sm:text-[38px]">
            Your money, <span className="font-serif font-medium italic">at a glance.</span>
          </h1>
          <p className="mt-2 text-sm text-muted">
            {data
              ? `Here's how ${monthLabel(month)} is shaping up · ${pluralize(data.summary.transaction_count, "purchase")}.`
              : `Here's how ${monthLabel(month)} is shaping up.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <MonthPicker months={months} value={month} onChange={setMonth} />
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={loading}
            className="grid h-10 w-10 place-items-center rounded-full border border-line bg-paper text-ink-soft shadow-sm transition-colors hover:border-ink/20 hover:text-ink disabled:opacity-50"
            aria-label="Refresh dashboard"
            title="Refresh"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {loading && !data && (
        <div className="mt-7 space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatSkeleton />
            <StatSkeleton />
            <StatSkeleton />
            <StatSkeleton />
          </div>
          <div className="grid gap-5 xl:grid-cols-12">
            <div className="card p-6 xl:col-span-7">
              <div className="skeleton h-5 w-48 rounded-lg" />
              <div className="skeleton mt-2 h-3 w-64 rounded-full" />
              <div className="mt-6 flex flex-col items-center gap-6 md:flex-row">
                <div className="skeleton h-[230px] w-[230px] rounded-full" />
                <div className="w-full flex-1 space-y-3">
                  {[0, 1, 2, 3, 4].map((row) => (
                    <div key={row} className="skeleton h-8 w-full rounded-xl" />
                  ))}
                </div>
              </div>
            </div>
            <div className="card p-6 xl:col-span-5">
              <div className="skeleton h-5 w-40 rounded-lg" />
              <div className="skeleton mt-2 h-3 w-52 rounded-full" />
              <div className="mt-6 space-y-4">
                {[0, 1, 2, 3, 4, 5].map((row) => (
                  <div key={row} className="flex items-center gap-3">
                    <div className="skeleton h-9 w-9 rounded-xl" />
                    <div className="skeleton h-4 flex-1 rounded-full" />
                    <div className="skeleton h-4 w-20 rounded-full" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {error && !data && (
        <div className="card animate-fade-up mt-7 flex flex-col items-center px-6 py-14 text-center">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-coral-soft text-coral">
            <AlertCircle size={26} />
          </div>
          <h2 className="mt-4 text-lg font-extrabold tracking-tight">We couldn&apos;t load your overview</h2>
          <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{error}</p>
          <button type="button" onClick={() => void refresh()} className="btn-primary mt-5">
            <RefreshCw size={15} />
            Try again
          </button>
        </div>
      )}

      {data && summary && previous && (
        <>
          {data.uncategorised_count > 0 && (
            <div className="animate-fade-up mt-6 flex flex-col gap-3 rounded-2xl border border-[#f0dfb5] bg-[#fff8e6] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#f9e7ba] text-[#8a6416]">
                  <AlertCircle size={16} />
                </span>
                <div>
                  <p className="text-sm font-extrabold text-[#5c4514]">
                    {data.uncategorised_count === 1
                      ? "1 transaction still needs a category"
                      : `${data.uncategorised_count} transactions still need a category`}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#8a7340]">
                    Sorting them sharpens your breakdown and makes next month&apos;s import smarter.
                  </p>
                </div>
              </div>
              <Link
                to={`/transactions?month=${month}&needs_category=1`}
                className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full bg-[#5c4514] px-4 py-2 text-xs font-extrabold text-[#fff8e6] transition-colors hover:bg-[#46340d] sm:self-auto"
              >
                Review now
                <ArrowRight size={14} />
              </Link>
            </div>
          )}

          {/* Stat cards */}
          <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div
              className="animate-fade-up relative overflow-hidden rounded-3xl bg-forest p-5 text-white shadow-card sm:p-6"
              style={{ animationDelay: "40ms" }}
            >
              <div
                className="pointer-events-none absolute -top-12 -right-10 h-44 w-44 rounded-full bg-[#2e7b5d] opacity-55 blur-2xl"
                aria-hidden="true"
              />
              <div className="dot-grid pointer-events-none absolute inset-x-0 bottom-0 h-24 opacity-30" aria-hidden="true" />
              <div className="relative flex items-center justify-between">
                <span className="eyebrow text-white/50">Total spent</span>
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-white/10 text-moss">
                  <Wallet size={17} />
                </span>
              </div>
              <p className="tnum relative mt-5 text-[30px] leading-none font-extrabold tracking-[-0.04em] sm:text-[34px]">
                {formatINR(summary.total_spent_paise)}
              </p>
              <div className="relative mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold">
                {spendDelta === null ? (
                  <span className="rounded-full bg-white/10 px-2.5 py-1 text-white/65">
                    {previous.total_spent_paise === 0 && data.summary.total_spent_paise > 0
                      ? "No spend recorded last month"
                      : "Nothing spent yet"}
                  </span>
                ) : spendDelta > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-coral/20 px-2.5 py-1 text-[#ffc6b9]">
                    <TrendingUp size={13} />
                    {spendDelta}% vs {monthLabelShort(previous.month)}
                  </span>
                ) : spendDelta < 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-moss/15 px-2.5 py-1 text-moss">
                    <TrendingDown size={13} />
                    {Math.abs(spendDelta)}% vs {monthLabelShort(previous.month)}
                  </span>
                ) : (
                  <span className="rounded-full bg-white/10 px-2.5 py-1 text-white/65">
                    Same as {monthLabelShort(previous.month)}
                  </span>
                )}
              </div>
              <p className="relative mt-3 text-[11px] font-semibold text-white/45">
                {summary.split_recovered_paise > 0
                  ? `Already adjusted for ${formatINR(summary.split_recovered_paise)} in split shares.`
                  : "Income, transfers and settlements are left out."}
              </p>
            </div>

            <div className="card animate-fade-up p-5 sm:p-6" style={{ animationDelay: "80ms" }}>
              <div className="flex items-center justify-between">
                <span className="eyebrow text-muted">Money in</span>
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#e4f4ec] text-forest-600">
                  <ArrowDownLeft size={17} />
                </span>
              </div>
              <p className="tnum mt-5 text-[30px] leading-none font-extrabold tracking-[-0.04em] text-ink sm:text-[34px]">
                {formatINR(summary.total_income_paise)}
              </p>
              <p className="mt-4 text-xs font-semibold text-muted">
                {summary.total_income_paise > 0 ? "Salary & other credits this month" : "No credits recorded this month"}
              </p>
            </div>

            <div className="card animate-fade-up p-5 sm:p-6" style={{ animationDelay: "120ms" }}>
              <div className="flex items-center justify-between">
                <span className="eyebrow text-muted">Net cash flow</span>
                <span
                  className={`grid h-9 w-9 place-items-center rounded-xl ${
                    summary.net_paise >= 0 ? "bg-forest-50 text-forest" : "bg-coral-soft text-coral"
                  }`}
                >
                  <PiggyBank size={17} />
                </span>
              </div>
              <p
                className={`tnum mt-5 text-[30px] leading-none font-extrabold tracking-[-0.04em] sm:text-[34px] ${
                  summary.net_paise >= 0 ? "text-ink" : "text-coral"
                }`}
              >
                {formatINR(summary.net_paise, { signed: true })}
              </p>
              <p className="mt-4 text-xs font-semibold text-muted">
                {savingsRate !== null
                  ? savingsRate >= 0
                    ? `You kept ${savingsRate}% of what came in`
                    : "Spending outpaced income this month"
                  : summary.total_spent_paise > 0
                    ? "Spent without recorded income"
                    : "No activity to net yet"}
              </p>
            </div>

            <Link
              to="/splits"
              className="animate-fade-up group relative block overflow-hidden rounded-3xl border border-[#ddd5f2] bg-[#f5f2fc] p-5 shadow-card transition-all hover:-translate-y-0.5 hover:border-[#c9bdeb] hover:shadow-float sm:p-6"
              style={{ animationDelay: "160ms" }}
            >
              <div className="flex items-center justify-between">
                <span className="eyebrow text-[#6a5894]">Owed to you</span>
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#e7e0f8] text-[#5b43a0]">
                  <UsersRound size={17} />
                </span>
              </div>
              <p className="tnum mt-5 text-[30px] leading-none font-extrabold tracking-[-0.04em] text-ink sm:text-[34px]">
                {formatINR(data.owed_to_you_paise)}
              </p>
              <p className="mt-4 flex items-center gap-1 text-xs font-bold text-[#5b43a0]">
                {data.owed_to_you_paise > 0 ? "From shared bills" : "Everyone's settled up"}
                <ChevronRight
                  size={14}
                  className="transition-transform group-hover:translate-x-0.5"
                />
              </p>
            </Link>
          </div>

          {/* Charts & activity */}
          <div className="mt-5 grid gap-5 xl:grid-cols-12">
            <section className="card animate-fade-up p-5 sm:p-6 xl:col-span-7" style={{ animationDelay: "200ms" }}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold tracking-[-0.02em] text-ink">Where it went</h2>
                  <p className="mt-0.5 text-xs text-muted">
                    Spending by category · after split shares and refunds
                  </p>
                </div>
                {data.categories.length > 0 && (
                  <span className="hidden shrink-0 rounded-full bg-ink/[0.05] px-3 py-1.5 text-[11px] font-bold text-ink-soft sm:inline-flex">
                    {pluralize(data.categories.length, "category", "categories")}
                  </span>
                )}
              </div>

              {pieData.length === 0 ? (
                <EmptyState
                  compact
                  icon={<Wallet size={24} />}
                  title="No spending in this month"
                  description="Once you import a statement or add an expense, your category breakdown will appear here."
                />
              ) : (
                <div className="mt-4 flex flex-col items-center gap-5 md:flex-row">
                  <div className="relative h-[240px] w-full max-w-[240px] shrink-0 md:w-[240px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={pieData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={76}
                          outerRadius={102}
                          paddingAngle={2.5}
                          cornerRadius={5}
                          startAngle={90}
                          endAngle={-270}
                          stroke="none"
                        >
                          {pieData.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(value, name) => [formatINR(Number(value)), String(name)]}
                          contentStyle={{
                            borderRadius: 16,
                            border: "1px solid #e7e2d7",
                            boxShadow: "0 18px 40px -20px rgba(23,36,30,0.3)",
                            fontFamily: "inherit",
                            fontSize: 12,
                            fontWeight: 700,
                            padding: "10px 14px",
                          }}
                          itemStyle={{ color: "#17241e", padding: "1px 0" }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-[10px] font-extrabold tracking-[0.16em] text-muted uppercase">
                        Total spent
                      </span>
                      <span className="tnum mt-1 text-[22px] font-extrabold tracking-[-0.03em] text-ink">
                        {formatCompactINR(summary.total_spent_paise)}
                      </span>
                    </div>
                  </div>

                  <div className="w-full min-w-0 flex-1 space-y-0.5">
                    {data.categories.map((category) => (
                      <div
                        key={category.category_id}
                        className="flex items-center gap-2.5 border-b border-line/60 py-2 last:border-0"
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: category.color }}
                        />
                        <span className="min-w-0 flex-1 truncate text-sm font-bold text-ink-soft">
                          {category.name}
                        </span>
                        <span className="tnum w-11 shrink-0 text-right text-[11px] font-bold text-muted">
                          {Math.round(category.percentage)}%
                        </span>
                        <span className="tnum w-[84px] shrink-0 text-right text-[13px] font-extrabold text-ink sm:w-[96px]">
                          {formatINR(category.amount_paise)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <section
              className="card animate-fade-up flex flex-col p-5 sm:p-6 xl:col-span-5"
              style={{ animationDelay: "240ms" }}
            >
              <div>
                <h2 className="text-lg font-extrabold tracking-[-0.02em] text-ink">Top merchants</h2>
                <p className="mt-0.5 text-xs text-muted">Where the biggest chunks went</p>
              </div>

              {data.merchants.length === 0 ? (
                <EmptyState
                  compact
                  icon={<ReceiptText size={24} />}
                  title="No merchants to rank yet"
                  description="Your biggest spending spots will show up here."
                />
              ) : (
                <>
                  <div className="mt-4">
                    {data.merchants.map((merchant) => (
                      <div
                        key={`${merchant.merchant}-${merchant.category_name}`}
                        className="border-b border-line/60 py-3 first:pt-1 last:border-0 last:pb-0"
                      >
                      <div className="flex items-center gap-3">
                        <MerchantAvatar
                          name={merchant.merchant}
                          color={merchant.category_color}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="truncate text-sm font-bold text-ink">
                              {merchant.merchant}
                            </span>
                            <span className="tnum shrink-0 text-sm font-extrabold text-ink">
                              {formatINR(merchant.amount_paise)}
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-center gap-2.5">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/[0.055]">
                              <div
                                className="animate-grow h-full rounded-full"
                                style={{
                                  width: `${topMerchantAmount ? Math.max(6, (merchant.amount_paise / topMerchantAmount) * 100) : 6}%`,
                                  backgroundColor: merchant.category_color,
                                }}
                              />
                            </div>
                            <span className="shrink-0 text-[11px] font-semibold text-muted">
                              {merchant.category_name} · {Math.round(merchant.percentage)}%
                            </span>
                          </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <Link
                    to={`/transactions?month=${month}`}
                    className="mt-auto inline-flex w-full items-center gap-1 border-t border-line/70 pt-3.5 text-xs font-extrabold text-forest transition-colors hover:text-forest-600"
                  >
                    See all transactions
                    <ChevronRight size={14} />
                  </Link>
                </>
              )}
            </section>

            <section
              className="card animate-fade-up min-w-0 p-5 sm:p-6 xl:col-span-7"
              style={{ animationDelay: "280ms" }}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold tracking-[-0.02em] text-ink">Daily rhythm</h2>
                  <p className="mt-0.5 text-xs text-muted">
                    How your spending moved through {monthLabel(month)}
                  </p>
                </div>
                {dailyMax > 0 && (
                  <span className="rounded-full bg-coral-soft px-3 py-1.5 text-[11px] font-bold text-[#a6432c]">
                    Peak day · {formatINR(dailyMax)}
                  </span>
                )}
              </div>

              {dailyMax === 0 ? (
                <EmptyState
                  compact
                  icon={<TrendingUp size={24} />}
                  title="Nothing to chart yet"
                  description="Spending across the days of the month will show up here."
                />
              ) : (
                <div className="mt-5 h-[240px] w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.daily} margin={{ top: 8, right: 4, left: -14, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="#e7e2d7" strokeDasharray="3 6" />
                      <XAxis
                        dataKey="date"
                        tickFormatter={(value) => String(Number(String(value).slice(8, 10)))}
                        interval={dailyInterval}
                        tickLine={false}
                        axisLine={false}
                        tickMargin={10}
                        tick={{ fill: "#748077", fontSize: 11, fontWeight: 600 }}
                      />
                      <YAxis
                        tickFormatter={(value) => formatCompactINR(Number(value))}
                        tickLine={false}
                        axisLine={false}
                        width={54}
                        tick={{ fill: "#748077", fontSize: 11, fontWeight: 600 }}
                      />
                      <Tooltip
                        cursor={{ fill: "rgba(20, 61, 43, 0.055)" }}
                        formatter={(value) => [formatINR(Number(value)), "Spent"]}
                        labelFormatter={(label) => formatDayShort(String(label))}
                        contentStyle={{
                          borderRadius: 16,
                          border: "1px solid #e7e2d7",
                          boxShadow: "0 18px 40px -20px rgba(23,36,30,0.3)",
                          fontFamily: "inherit",
                          fontSize: 12,
                          fontWeight: 700,
                          padding: "10px 14px",
                        }}
                        itemStyle={{ color: "#17241e" }}
                      />
                      <Bar dataKey="amount_paise" radius={[5, 5, 0, 0]} maxBarSize={16} animationDuration={700}>
                        {data.daily.map((day) => (
                          <Cell
                            key={day.date}
                            fill={day.amount_paise === dailyMax ? "#EE6A4B" : "#1B5A40"}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            <section className="card animate-fade-up p-5 sm:p-6 xl:col-span-5" style={{ animationDelay: "320ms" }}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold tracking-[-0.02em] text-ink">Recent activity</h2>
                  <p className="mt-0.5 text-xs text-muted">Tap a transaction to edit it</p>
                </div>
                <Link
                  to={`/transactions?month=${month}`}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-extrabold text-forest transition-colors hover:bg-forest-50"
                >
                  View all
                  <ChevronRight size={14} />
                </Link>
              </div>

              {data.recent_transactions.length === 0 ? (
                <EmptyState
                  compact
                  icon={<ReceiptText size={24} />}
                  title="A quiet month so far"
                  description="Import a bank statement or add an expense to start filling this month."
                  action={
                    <button type="button" onClick={() => setAddOpen(true)} className="btn-secondary px-4 py-2 text-xs">
                      Add transaction
                    </button>
                  }
                />
              ) : (
                <div className="mt-3">
                  {data.recent_transactions.map((txn) => {
                    const isCredit = txn.direction === "credit";
                    return (
                      <button
                        key={txn.id}
                        type="button"
                        onClick={() => setSelectedTxn(txn)}
                        className="-mx-2 flex w-[calc(100%+16px)] items-center gap-3 rounded-2xl px-2 py-2.5 text-left transition-colors hover:bg-canvas/70"
                      >
                        <MerchantAvatar
                          name={txn.merchant}
                          color={txn.category.color}
                          size="sm"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold text-ink">
                            {txn.merchant}
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] font-semibold text-muted">
                            {dateGroupLabel(txn.date)} · {txn.category.name}
                            {txn.split ? " · Split" : ""}
                            {txn.is_excluded ? " · Excluded" : ""}
                          </span>
                        </span>
                        <span
                          className={`tnum shrink-0 text-sm font-extrabold ${
                            txn.is_excluded
                              ? "text-muted line-through"
                              : isCredit
                                ? "text-forest-600"
                                : "text-ink"
                          }`}
                        >
                          {isCredit ? "+" : "−"}
                          {formatINR(txn.amount_paise)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      <TransactionDetailModal
        transaction={selectedTxn}
        open={Boolean(selectedTxn)}
        categories={categories}
        onClose={() => setSelectedTxn(null)}
        onUpdated={handleUpdated}
        onDeleted={handleDeleted}
      />

      <AddTransactionModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        categories={categories}
        defaultMonth={month}
        onCreated={handleCreated}
      />
    </div>
  );
}
