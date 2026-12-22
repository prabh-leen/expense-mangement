import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  maxWidth?: string;
}

export function Modal({ open, onClose, children, maxWidth = "max-w-lg" }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-5">
      <div
        className="animate-fade-in absolute inset-0 bg-ink/45 backdrop-blur-[3px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        className={`animate-scale-in relative z-10 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-[28px] bg-paper shadow-float sm:max-h-[88vh] sm:rounded-[28px] ${maxWidth}`}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

interface ModalHeaderProps {
  icon?: ReactNode;
  title: string;
  subtitle?: string;
  onClose: () => void;
  tone?: "default" | "forest";
}

export function ModalHeader({ icon, title, subtitle, onClose, tone = "default" }: ModalHeaderProps) {
  return (
    <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4 sm:px-7 sm:pt-7">
      <div className="flex min-w-0 items-start gap-3.5">
        {icon && (
          <div
            className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ${
              tone === "forest" ? "bg-forest text-moss" : "bg-forest-50 text-forest"
            }`}
          >
            {icon}
          </div>
        )}
        <div className="min-w-0">
          <h2 className="text-xl font-extrabold tracking-[-0.02em] text-ink">{title}</h2>
          {subtitle && <p className="mt-1 text-sm leading-relaxed text-muted">{subtitle}</p>}
        </div>
      </div>
      <button
        type="button"
        onClick={onClose}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink/5 text-ink-soft transition-colors hover:bg-ink/10 hover:text-ink"
        aria-label="Close dialog"
      >
        <X size={17} />
      </button>
    </div>
  );
}
