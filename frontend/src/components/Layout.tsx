import { Suspense, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeftRight,
  LayoutDashboard,
  Lightbulb,
  LoaderCircle,
  LogOut,
  Menu,
  UploadCloud,
  UsersRound,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { initials } from "../lib/format";
import { Logo } from "./Logo";

const NAV_ITEMS = [
  { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/transactions", label: "Transactions", icon: ArrowLeftRight, end: false },
  { to: "/import", label: "Import statement", icon: UploadCloud, end: false },
  { to: "/splits", label: "Split bills", icon: UsersRound, end: false },
];

function SidebarContent({ onNavigate, onClose }: { onNavigate?: () => void; onClose?: () => void }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    onNavigate?.();
    navigate("/login", { replace: true });
  };

  return (
    <div className="relative flex h-full flex-col overflow-hidden px-5 py-6">
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-24 -right-24 h-64 w-64 rounded-full bg-[#2b7256] opacity-50 blur-3xl" />
        <div className="dot-grid absolute inset-x-0 bottom-0 h-64 opacity-35 [mask-image:linear-gradient(to_top,black,transparent)]" />
      </div>

      <div className="relative z-10 flex items-center justify-between px-2">
        <div onClick={onNavigate}>
          <Logo onDark showTagline />
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        )}
      </div>

      <div className="relative z-10 mt-11">
        <p className="eyebrow px-3.5 text-white/35">Workspace</p>
        <nav className="mt-3 flex flex-col gap-1.5" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onNavigate}
              className={({ isActive }) =>
                `group flex items-center gap-3 rounded-2xl px-3.5 py-3 text-sm font-bold transition-all duration-200 ${
                  isActive
                    ? "bg-moss text-forest shadow-[0_12px_34px_-16px_rgba(215,242,107,0.7)]"
                    : "text-white/65 hover:bg-white/[0.07] hover:text-white"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <item.icon
                    size={18}
                    strokeWidth={isActive ? 2.5 : 2}
                    className={isActive ? "text-forest" : "text-white/55 group-hover:text-white"}
                  />
                  <span>{item.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="relative z-10 mt-auto space-y-4">
        <div className="rounded-2xl border border-white/10 bg-white/[0.055] p-4">
          <div className="flex items-center gap-2 text-moss">
            <Lightbulb size={15} />
            <span className="eyebrow">Good to know</span>
          </div>
          <p className="mt-2 text-[13px] leading-relaxed text-white/65">
            Split bills count only your share as spending. Settlements never count as expenses.
          </p>
        </div>

        <div className="flex items-center gap-3 px-1">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-moss text-xs font-extrabold text-forest">
            {initials(user?.name ?? "You")}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-white">{user?.name}</p>
            <p className="truncate text-[11px] text-white/45">{user?.email}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/55 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}

export function Layout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", handleKey);
    };
  }, [menuOpen]);

  return (
    <div className="min-h-screen bg-canvas">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[264px] bg-forest lg:block">
        <SidebarContent />
      </aside>

      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="animate-fade-in absolute inset-0 bg-ink/55 backdrop-blur-sm"
            onClick={() => setMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="animate-fade-in absolute inset-y-0 left-0 w-[286px] max-w-[86vw] bg-forest shadow-float">
            <SidebarContent onNavigate={() => setMenuOpen(false)} onClose={() => setMenuOpen(false)} />
          </aside>
        </div>
      )}

      <div className="lg:pl-[264px]">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line/80 bg-canvas/85 px-4 py-3 backdrop-blur-md sm:px-7 lg:hidden">
          <Logo />
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className="grid h-11 w-11 place-items-center rounded-2xl border border-line bg-paper text-ink shadow-sm transition-colors hover:bg-white"
            aria-label="Open menu"
          >
            <Menu size={20} />
          </button>
        </header>

        <main className="mx-auto w-full max-w-[1480px] px-4 pt-6 pb-16 sm:px-7 lg:px-10 lg:pt-9 lg:pb-20">
          <Suspense
            fallback={
              <div className="flex items-center justify-center gap-2.5 py-28 text-sm font-bold text-muted">
                <LoaderCircle size={17} className="animate-spin" />
                Loading your workspace…
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
