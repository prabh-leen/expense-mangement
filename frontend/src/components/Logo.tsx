import { Link } from "react-router-dom";

export function LogoMark({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const dimensions = size === "lg" ? "h-11 w-11 rounded-[14px]" : size === "sm" ? "h-8 w-8 rounded-[10px]" : "h-9 w-9 rounded-xl";
  const icon = size === "lg" ? "h-6 w-6" : "h-5 w-5";
  return (
    <span className={`grid shrink-0 place-items-center bg-moss ${dimensions}`}>
      <svg viewBox="0 0 24 24" className={icon} aria-hidden="true">
        <rect x="4" y="14" width="3.5" height="6" rx="1.75" fill="#143D2B" />
        <rect x="10.25" y="10" width="3.5" height="10" rx="1.75" fill="#143D2B" />
        <rect x="16.5" y="6.5" width="3.5" height="13.5" rx="1.75" fill="#143D2B" />
        <circle cx="18.25" cy="3.7" r="1.7" fill="#EE6A4B" />
      </svg>
    </span>
  );
}

interface LogoProps {
  onDark?: boolean;
  to?: string;
  size?: "sm" | "md" | "lg";
  showTagline?: boolean;
}

export function Logo({ onDark = false, to = "/", size = "md", showTagline = false }: LogoProps) {
  return (
    <Link to={to} className="group inline-flex items-center gap-2.5" aria-label="Paisa home">
      <LogoMark size={size} />
      <span className="flex flex-col leading-none">
        <span
          className={`${size === "lg" ? "text-[28px]" : "text-[22px]"} font-extrabold tracking-[-0.04em] ${
            onDark ? "text-white" : "text-ink"
          }`}
        >
          paisa<span className="text-coral">.</span>
        </span>
        {showTagline && (
          <span
            className={`mt-1 text-[10px] font-bold tracking-[0.2em] uppercase ${
              onDark ? "text-white/45" : "text-muted"
            }`}
          >
            money, clearly
          </span>
        )}
      </span>
    </Link>
  );
}
