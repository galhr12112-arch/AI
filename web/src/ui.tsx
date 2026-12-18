import { createContext, useContext, useEffect, useId, useRef, type ReactNode } from "react";
import type { AppConfig, Me } from "./api";
import { fmt } from "./util";

// ---------- app context ----------

export interface AppCtx {
  me: Me;
  config: AppConfig;
  setMe: (m: Me) => void;
  refreshMe: () => Promise<void>;
  toast: (msg: string, kind?: "ok" | "error") => void;
  openPaywall: (reason?: string) => void;
}
export const AppContext = createContext<AppCtx | null>(null);
export function useApp(): AppCtx {
  const c = useContext(AppContext);
  if (!c) throw new Error("AppContext missing");
  return c;
}

// ---------- icons (24px stroke icons) ----------

const paths: Record<string, ReactNode> = {
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  camera: (
    <>
      <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
  text: <path d="M5 6h14M5 11h14M5 16h9" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="m20 20-4.5-4.5" />
    </>
  ),
  star: <path d="m12 4 2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z" />,
  bolt: <path d="M13 3 5 14h6l-1 7 8-11h-6z" />,
  barcode: <path d="M4 6v12M7 6v12M10 6v12M14 6v12M17 6v12M20 6v12M4 4h3M17 4h3M4 20h3M17 20h3" />,
  today: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  chart: <path d="M4 19h16M7 16v-5M12 16V7M17 16v-8" />,
  gear: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
    </>
  ),
  chevronL: <path d="m15 6-6 6 6 6" />,
  chevronR: <path d="m9 6 6 6-6 6" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  check: <path d="m5 12 5 5 9-10" />,
  trash: <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" />,
  drop: <path d="M12 4c3 4 6 7 6 10a6 6 0 0 1-12 0c0-3 3-6 6-10z" />,
  flame: <path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z" />,
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  sparkle: <path d="M12 4l1.8 4.6L18 10l-4.2 1.4L12 16l-1.8-4.6L6 10l4.2-1.4zM18 16l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />,
  copy: (
    <>
      <rect x="8" y="8" width="11" height="11" rx="2" />
      <path d="M5 15V5h10" />
    </>
  ),
  scale: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="M9 9.5a4 4 0 0 1 6 0l-2 2.5" />
    </>
  ),
  download: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  edit: <path d="M5 19h4L19 9l-4-4L5 15zM14 6l4 4" />,
  info: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 11v5M12 8h.01" />
    </>
  ),
};

export function Icon({ name, size = 20, label }: { name: keyof typeof paths | string; size?: number; label?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {paths[name]}
    </svg>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <span className="logo">
      <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden>
        <rect width="512" height="512" rx="116" fill="var(--logo-bg)" />
        <g fill="var(--ember)">
          <rect x="150" y="214" width="40" height="110" rx="20" />
          <rect x="236" y="164" width="40" height="160" rx="20" />
          <rect x="322" y="110" width="40" height="214" rx="20" />
        </g>
        <path d="M150 300 h212 v24 a70 70 0 0 1 -70 70 h-12 v52 a24 24 0 0 1 -48 0 v-52 h-12 a70 70 0 0 1 -70 -70z" fill="var(--logo-fg)" />
      </svg>
      <span className="logo-word">Forkcast</span>
    </span>
  );
}

// ---------- bottom sheet ----------

export function Sheet({
  open,
  onClose,
  title,
  children,
  full,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  full?: boolean;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Only the topmost sheet responds, so stacked sheets close one at a time.
      const sheets = document.querySelectorAll(".sheet");
      if (sheets[sheets.length - 1] === ref.current) onClose();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`sheet ${full ? "sheet-full" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} ref={ref}>
        <div className="sheet-head">
          <h2 id={titleId}>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>
  );
}

// ---------- calorie ring ----------

export function CalorieRing({ eaten, target }: { eaten: number; target: number }) {
  const r = 74;
  const c = 2 * Math.PI * r;
  const pct = target > 0 ? eaten / target : 0;
  const over = pct > 1;
  const shown = Math.min(pct, 1);
  const left = Math.round(target - eaten);
  return (
    <div className="ring" role="img" aria-label={`${fmt(eaten)} of ${fmt(target)} calories eaten, ${over ? `${fmt(-left)} over` : `${fmt(left)} left`}`}>
      <svg viewBox="0 0 180 180" width="180" height="180" aria-hidden>
        <circle cx="90" cy="90" r={r} className="ring-track" />
        <circle
          cx="90"
          cy="90"
          r={r}
          className={`ring-fill ${over ? "over" : ""}`}
          strokeDasharray={`${c * shown} ${c}`}
          transform="rotate(-90 90 90)"
        />
      </svg>
      <div className="ring-center">
        <div className="ring-num">{fmt(Math.abs(left))}</div>
        <div className="ring-label">{over ? "kcal over" : "kcal left"}</div>
      </div>
    </div>
  );
}

export function MacroBar({ label, value, target, unit, kind }: { label: string; value: number; target: number; unit: string; kind: string }) {
  const pct = target > 0 ? Math.min(100, (value / target) * 100) : 0;
  return (
    <div className="macro">
      <div className="macro-top">
        <span className="macro-label">
          <i className={`dot dot-${kind}`} aria-hidden />
          {label}
        </span>
        <span className="macro-val">
          {fmt(value)}
          <span className="muted">
            {" "}
            / {fmt(target)} {unit}
          </span>
        </span>
      </div>
      <div className="bar" role="progressbar" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={Math.round(target)}>
        <div className={`bar-fill fill-${kind}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={value === o.value} className={value === o.value ? "on" : ""} onClick={() => onChange(o.value)} type="button">
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return <span className="spinner" role="status" aria-label={label} />;
}

export function ProBadge() {
  return <span className="pro-badge">PRO</span>;
}
