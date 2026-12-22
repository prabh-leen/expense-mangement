import { useState, type FormEvent, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Eye,
  EyeOff,
  LoaderCircle,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  UsersRound,
} from "lucide-react";
import { Logo } from "../components/Logo";
import { useAuth } from "../context/AuthContext";

type Mode = "login" | "register";

function FieldShell({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted">
        {icon}
      </span>
      {children}
    </div>
  );
}

const SPEND_BARS = [
  { label: "Rent", width: "38%", color: "#D7F26B", value: "38%" },
  { label: "Investments", width: "14%", color: "#8FD3B5", value: "14%" },
  { label: "Food & dining", width: "9%", color: "#F28B70", value: "9%" },
];

export function LoginPage() {
  const { user, login, register, loginDemo } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from || "/";

  const [mode, setMode] = useState<Mode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  if (user) return <Navigate to={from} replace />;

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (mode === "register" && name.trim().length < 2) {
      setError("Please tell us your name.");
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    if (mode === "register" && password.length < 8) {
      setError("Your password needs at least 8 characters.");
      return;
    }
    if (!password) {
      setError("Enter your password.");
      return;
    }

    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(email.trim(), password);
      } else {
        await register(name.trim(), email.trim(), password);
      }
      navigate(from, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemo = async () => {
    setError(null);
    setDemoLoading(true);
    try {
      await loginDemo();
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open the demo workspace.");
    } finally {
      setDemoLoading(false);
    }
  };

  const busy = submitting || demoLoading;

  return (
    <div className="min-h-screen bg-canvas lg:grid lg:grid-cols-[1.06fr_0.94fr]">
      {/* Left: brand story */}
      <section className="hero-grid relative hidden overflow-hidden bg-forest px-10 py-10 text-white lg:flex lg:flex-col xl:px-16 xl:py-12">
        <div
          className="pointer-events-none absolute -top-32 -right-24 h-[440px] w-[440px] rounded-full bg-[#2c7a5b] opacity-45 blur-[110px]"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-40 -left-24 h-[420px] w-[420px] rounded-full bg-[#ee6a4b] opacity-[0.13] blur-[100px]"
          aria-hidden="true"
        />

        <div className="relative z-10">
          <Logo onDark size="lg" showTagline to="/login" />
        </div>

        <div className="relative z-10 my-auto max-w-[600px] py-10">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3.5 py-1.5 text-[11px] font-extrabold tracking-[0.16em] text-moss uppercase">
            <Sparkles size={13} />
            Expenses, minus the headache
          </div>

          <h1 className="mt-6 font-serif text-[52px] leading-[0.98] tracking-[-0.025em] text-white xl:text-[66px]">
            Your money,
            <br />
            <span className="text-moss italic">finally</span> making sense.
          </h1>

          <p className="mt-6 max-w-[470px] text-[15px] leading-relaxed text-white/65">
            Drop in a bank statement. Paisa sorts every Zepto run and Zomato night into
            place, shows where the month went, and splits the big bills without the
            awkward maths.
          </p>

          <div className="mt-9 max-w-[430px] rounded-[26px] border border-white/10 bg-white/[0.07] p-5 shadow-[0_30px_70px_-30px_rgba(0,0,0,0.6)] backdrop-blur-md">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-extrabold tracking-[0.18em] text-white/45 uppercase">
                  This month&apos;s snapshot
                </p>
                <p className="mt-1.5 text-[28px] leading-none font-extrabold tracking-[-0.03em] text-white">
                  ₹73,817
                </p>
              </div>
              <span className="rounded-full bg-moss/15 px-3 py-1.5 text-[11px] font-bold text-moss">
                After split shares
              </span>
            </div>

            <div className="mt-5 space-y-3">
              {SPEND_BARS.map((bar, index) => (
                <div key={bar.label}>
                  <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-white/60">
                    <span>{bar.label}</span>
                    <span>{bar.value}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-white/10">
                    <div
                      className="animate-grow h-full rounded-full"
                      style={{
                        width: bar.width,
                        backgroundColor: bar.color,
                        animationDelay: `${0.15 + index * 0.1}s`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-white/10 pt-4">
              <div className="flex items-center">
                {["P", "R", "N"].map((letter, index) => (
                  <span
                    key={letter}
                    className="-ml-2 grid h-8 w-8 place-items-center rounded-full border-2 border-[#204733] bg-[#D7F26B] text-[11px] font-extrabold text-forest first:ml-0"
                    style={{ backgroundColor: ["#D7F26B", "#F4B69F", "#A8D5F2"][index] }}
                  >
                    {letter}
                  </span>
                ))}
                <span className="ml-3 text-xs font-semibold text-white/60">
                  Priya, Rohan &amp; Neha owe you
                </span>
              </div>
              <span className="text-sm font-extrabold text-white">₹6,050</span>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-semibold text-white/45">
          <span className="inline-flex items-center gap-2">
            <ShieldCheck size={15} className="text-moss" />
            Local-first &amp; private
          </span>
          <span>Rules-based categorisation</span>
          <span>No bank login needed</span>
        </div>
      </section>

      {/* Right: auth form */}
      <section className="flex min-h-screen flex-col px-5 py-6 sm:px-8 lg:px-12 xl:px-20">
        <div className="flex items-center justify-between lg:hidden">
          <Logo showTagline />
        </div>

        <div className="flex flex-1 items-center justify-center py-10">
          <div className="animate-fade-up w-full max-w-[430px]">
            <p className="eyebrow text-forest-500">Welcome to Paisa</p>
            <h2 className="mt-3 text-[32px] leading-[1.12] font-extrabold tracking-[-0.04em] text-ink sm:text-[38px]">
              {mode === "login" ? (
                <>
                  Sign in to your <span className="font-serif font-medium italic">money.</span>
                </>
              ) : (
                <>
                  Start seeing your <span className="font-serif font-medium italic">money</span> clearly.
                </>
              )}
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              {mode === "login"
                ? "Pick up where you left off — your statements, categories and splits are waiting."
                : "Create a free workspace. Import a statement whenever you're ready."}
            </p>

            <div className="mt-7 grid grid-cols-2 rounded-full bg-ink/[0.055] p-1">
              <button
                type="button"
                onClick={() => switchMode("login")}
                className={`rounded-full py-2.5 text-sm font-bold transition-all ${
                  mode === "login"
                    ? "bg-paper text-ink shadow-sm"
                    : "text-muted hover:text-ink"
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => switchMode("register")}
                className={`rounded-full py-2.5 text-sm font-bold transition-all ${
                  mode === "register"
                    ? "bg-paper text-ink shadow-sm"
                    : "text-muted hover:text-ink"
                }`}
              >
                Create account
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
              {mode === "register" && (
                <div>
                  <label htmlFor="auth-name" className="field-label">
                    Your name
                  </label>
                  <FieldShell icon={<UserIcon size={17} />}>
                    <input
                      id="auth-name"
                      type="text"
                      className="field py-3.5 pr-4 pl-11"
                      placeholder="Aarav Sharma"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      autoComplete="name"
                      maxLength={80}
                    />
                  </FieldShell>
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="field-label">
                  Email address
                </label>
                <FieldShell icon={<Mail size={17} />}>
                  <input
                    id="auth-email"
                    type="email"
                    className="field py-3.5 pr-4 pl-11"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    autoComplete="email"
                  />
                </FieldShell>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="auth-password" className="field-label">
                    Password
                  </label>
                  {mode === "register" && (
                    <span className="mb-1.5 text-[11px] font-semibold text-muted">
                      At least 8 characters
                    </span>
                  )}
                </div>
                <FieldShell icon={<Lock size={17} />}>
                  <input
                    id="auth-password"
                    type={showPassword ? "text" : "password"}
                    className="field py-3.5 pr-12 pl-11"
                    placeholder={mode === "login" ? "Your password" : "Create a strong password"}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    className="absolute top-1/2 right-3.5 -translate-y-1/2 rounded-full p-1.5 text-muted transition-colors hover:bg-ink/5 hover:text-ink"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </FieldShell>
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-2xl border border-coral/20 bg-coral-soft px-4 py-3 text-sm font-semibold leading-snug text-[#9f3d26]"
                >
                  {error}
                </div>
              )}

              <button type="submit" disabled={busy} className="btn-primary w-full py-3.5">
                {submitting ? (
                  <>
                    <LoaderCircle size={17} className="animate-spin" />
                    {mode === "login" ? "Signing in…" : "Creating your workspace…"}
                  </>
                ) : (
                  <>
                    {mode === "login" ? "Sign in" : "Create my workspace"}
                    <ArrowRight size={17} />
                  </>
                )}
              </button>
            </form>

            <div className="my-6 flex items-center gap-3">
              <span className="h-px flex-1 bg-line" />
              <span className="text-[11px] font-bold tracking-[0.14em] text-muted uppercase">
                or explore first
              </span>
              <span className="h-px flex-1 bg-line" />
            </div>

            <button
              type="button"
              onClick={handleDemo}
              disabled={busy}
              className="group flex w-full items-center gap-3.5 rounded-2xl border border-forest/15 bg-forest-50 px-4 py-3.5 text-left transition-all hover:border-forest/30 hover:bg-[#e7f0ea] active:scale-[0.99] disabled:pointer-events-none disabled:opacity-50"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-forest text-moss">
                {demoLoading ? (
                  <LoaderCircle size={18} className="animate-spin" />
                ) : (
                  <UsersRound size={18} />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-extrabold text-forest">
                  {demoLoading ? "Opening the demo…" : "Explore the demo workspace"}
                </span>
                <span className="mt-0.5 block text-xs text-forest-500">
                  Three months of statements, categories and splits — ready to poke around.
                </span>
              </span>
              <ArrowRight
                size={17}
                className="shrink-0 text-forest transition-transform group-hover:translate-x-0.5"
              />
            </button>

            <p className="mt-6 flex items-center justify-center gap-2 text-center text-xs text-muted">
              <ShieldCheck size={14} className="shrink-0" />
              Local-first. Your statements never leave this machine.
            </p>
          </div>
        </div>

        <p className="pb-1 text-center text-[11px] font-semibold tracking-wide text-muted/80">
          Built for Indian bank statements · CSV, XLSX and PDF
        </p>
      </section>
    </div>
  );
}
