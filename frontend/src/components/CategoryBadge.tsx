import { withAlpha } from "../lib/format";

export function CategoryDot({ color, className = "h-2 w-2" }: { color: string; className?: string }) {
  return (
    <span
      className={`inline-block shrink-0 rounded-full ${className}`}
      style={{ backgroundColor: color }}
      aria-hidden="true"
    />
  );
}

interface CategoryBadgeProps {
  name: string;
  color: string;
  className?: string;
}

export function CategoryBadge({ name, color, className = "" }: CategoryBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold whitespace-nowrap text-ink-soft ${className}`}
      style={{ backgroundColor: withAlpha(color, 0.14) }}
    >
      <CategoryDot color={color} />
      {name}
    </span>
  );
}
