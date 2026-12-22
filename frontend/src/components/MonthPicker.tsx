import { CalendarDays, ChevronDown } from "lucide-react";
import { monthLabel } from "../lib/format";

interface MonthPickerProps {
  months: string[];
  value: string;
  onChange: (month: string) => void;
  className?: string;
  ariaLabel?: string;
}

export function MonthPicker({
  months,
  value,
  onChange,
  className = "",
  ariaLabel = "Select month",
}: MonthPickerProps) {
  const options = months.includes(value) ? months : [value, ...months];
  return (
    <div className={`relative inline-flex items-center ${className}`}>
      <CalendarDays
        size={15}
        className="pointer-events-none absolute left-3.5 text-muted"
        aria-hidden="true"
      />
      <select
        aria-label={ariaLabel}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="appearance-none rounded-full border border-line bg-paper py-2.5 pr-9 pl-9 text-sm font-bold text-ink shadow-sm transition-all outline-none hover:border-ink/20 focus:border-forest-500 focus:ring-4 focus:ring-forest-500/10"
      >
        {options.map((month) => (
          <option key={month} value={month}>
            {monthLabel(month)}
          </option>
        ))}
      </select>
      <ChevronDown
        size={15}
        className="pointer-events-none absolute right-3.5 text-muted"
        aria-hidden="true"
      />
    </div>
  );
}
