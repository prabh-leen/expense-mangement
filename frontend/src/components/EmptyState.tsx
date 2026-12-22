import type { ReactNode } from "react";

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  compact?: boolean;
}

export function EmptyState({ icon, title, description, action, compact = false }: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center ${
        compact ? "px-4 py-8" : "px-6 py-14"
      }`}
    >
      <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-forest-50 text-forest">
        {icon}
      </div>
      <h3 className="text-base font-extrabold tracking-tight text-ink">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted">{description}</p>
      {action && <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  );
}

interface MerchantAvatarProps {
  name: string;
  color?: string;
  size?: "sm" | "md" | "lg";
}

export function MerchantAvatar({ name, color = "#1B5A40", size = "md" }: MerchantAvatarProps) {
  const dims =
    size === "lg"
      ? "h-12 w-12 rounded-2xl text-sm"
      : size === "sm"
        ? "h-9 w-9 rounded-xl text-[11px]"
        : "h-11 w-11 rounded-2xl text-xs";

  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    words.length >= 2
      ? (words[0][0] + words[1][0]).toUpperCase()
      : name.trim().slice(0, 2).toUpperCase() || "?";

  return (
    <span
      className={`grid shrink-0 place-items-center font-extrabold tracking-wide text-ink ${dims}`}
      style={{ backgroundColor: `${color}1f`, color: "#22342B" }}
      aria-hidden="true"
    >
      {letters}
    </span>
  );
}
