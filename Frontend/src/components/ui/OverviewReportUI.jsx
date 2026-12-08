import { Loader2, PackageOpen, Search } from "lucide-react";

// Shared building blocks that reproduce the Production › Overview look
// (slate page, white header with stat pills, Filters card, one white report
// container with slate section bars, Overview table cells). Used by the
// Logistics reports so they all share that one style.

export const Spinner = ({ cls = "w-4 h-4" }) => (
  <Loader2 className={`animate-spin ${cls}`} />
);

const STAT_COLORS = {
  blue: ["bg-blue-50 border-blue-100", "text-blue-700", "text-blue-500"],
  emerald: [
    "bg-emerald-50 border-emerald-100",
    "text-emerald-700",
    "text-emerald-500",
  ],
  amber: ["bg-amber-50 border-amber-100", "text-amber-700", "text-amber-500"],
  red: ["bg-red-50 border-red-100", "text-red-700", "text-red-500"],
  indigo: [
    "bg-indigo-50 border-indigo-100",
    "text-indigo-700",
    "text-indigo-500",
  ],
  slate: ["bg-slate-50 border-slate-200", "text-slate-700", "text-slate-500"],
};

/** Whole page: slate background + white header + padded body. */
export const ReportPage = ({ title, subtitle, stats = [], children }) => (
  <div className="h-full flex flex-col bg-slate-100 overflow-hidden">
    <div className="sticky top-0 z-20 bg-white border-b border-slate-200 px-5 py-3 flex items-center justify-between shadow-sm shrink-0">
      <div>
        <h1 className="text-lg font-bold text-slate-800 tracking-tight leading-tight">
          {title}
        </h1>
        {subtitle && <p className="text-[11px] text-slate-400">{subtitle}</p>}
      </div>
      <div className="flex items-center gap-2">
        {stats
          .filter((s) => s && !s.hidden)
          .map(({ label, value, color = "blue" }) => {
            const [box, num, lbl] = STAT_COLORS[color] || STAT_COLORS.blue;
            return (
              <div
                key={label}
                className={`flex flex-col items-center px-4 py-1.5 rounded-lg border min-w-22.5 ${box}`}
              >
                <span className={`text-xl font-bold font-mono ${num}`}>
                  {value ?? 0}
                </span>
                <span
                  className={`text-[10px] font-medium uppercase tracking-wide ${lbl}`}
                >
                  {label}
                </span>
              </div>
            );
          })}
      </div>
    </div>
    <div className="flex-1 overflow-hidden flex flex-col p-4 gap-3">
      {children}
    </div>
  </div>
);

/** "Filters" card. */
export const FilterCard = ({ title = "Filters", extra, children }) => (
  <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 shrink-0">
    <div className="flex items-center gap-3 mb-3 flex-wrap">
      <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-widest">
        {title}
      </p>
      {extra}
    </div>
    <div className="flex flex-wrap gap-3 items-end">{children}</div>
  </div>
);

export const FieldLabel = ({ children }) => (
  <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1">
    {children}
  </label>
);

export const inputCls =
  "w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20";

/** Blue primary "Query" button. */
export const QueryButton = ({
  onClick,
  loading,
  disabled,
  label = "Query",
  icon = <Search className="w-4 h-4" />,
}) => (
  <button
    onClick={onClick}
    disabled={loading || disabled}
    className={`flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
      loading || disabled
        ? "bg-slate-200 text-slate-400 cursor-not-allowed"
        : "bg-blue-600 hover:bg-blue-700 text-white shadow-sm shadow-blue-200"
    }`}
  >
    {loading ? <Spinner cls="w-4 h-4" /> : icon}
    {loading ? "Fetching…" : label}
  </button>
);

const QUICK = {
  amber: "bg-amber-500 hover:bg-amber-600",
  emerald: "bg-emerald-600 hover:bg-emerald-700",
  indigo: "bg-indigo-600 hover:bg-indigo-700",
  slate: "bg-slate-600 hover:bg-slate-700",
};

/** Solid coloured quick button (Yesterday / Today / MTD …). */
export const QuickButton = ({
  onClick,
  loading,
  disabled,
  color = "amber",
  children,
}) => (
  <button
    onClick={onClick}
    disabled={loading || disabled}
    className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
      loading || disabled
        ? "bg-slate-200 text-slate-400 cursor-not-allowed"
        : `${QUICK[color]} text-white shadow-sm`
    }`}
  >
    {loading ? <Spinner cls="w-4 h-4" /> : null}
    {loading ? "Loading…" : children}
  </button>
);

/** Yesterday / Today / MTD trio. `loadingKey` is "yday" | "today" | "mtd". */
export const QuickRange = ({ onPick, loadingKey, disabled }) => (
  <>
    <QuickButton
      color="amber"
      loading={loadingKey === "yday"}
      disabled={disabled}
      onClick={() => onPick("yday")}
    >
      Yesterday
    </QuickButton>
    <QuickButton
      color="emerald"
      loading={loadingKey === "today"}
      disabled={disabled}
      onClick={() => onPick("today")}
    >
      Today
    </QuickButton>
    <QuickButton
      color="indigo"
      loading={loadingKey === "mtd"}
      disabled={disabled}
      onClick={() => onPick("mtd")}
    >
      MTD
    </QuickButton>
  </>
);

/** White rounded container that holds the report panels. */
export const ReportContainer = ({ title, right, children }) => (
  <div className="flex-1 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col min-h-0">
    {title && <SectionBar title={title} right={right} />}
    {children}
  </div>
);

/** Slate section header bar. */
export const SectionBar = ({ title, right, className = "px-4" }) => (
  <div
    className={`flex items-center justify-between gap-3 py-2.5 border-b bg-slate-100 border-slate-200 shrink-0 ${className}`}
  >
    <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
      {title}
    </span>
    {right && <div className="flex items-center gap-2">{right}</div>}
  </div>
);

/** Small grey/blue pill used for counts. */
export const CountPill = ({ children, active }) => (
  <span
    className={`inline-block font-bold px-2 py-0.5 rounded-md text-[11px] ${
      active ? "bg-blue-200 text-blue-800" : "bg-slate-200 text-slate-700"
    }`}
  >
    {children}
  </span>
);

/** Right-hand side panel (Overview's "Model-wise Summary" column). */
export const SidePanel = ({
  title,
  right,
  footer,
  width = "w-105",
  children,
}) => (
  <div
    className={`${width} shrink-0 border-l border-slate-200 flex flex-col min-h-0 bg-slate-50/50`}
  >
    <SectionBar title={title} right={right} className="px-3" />
    <div className="flex-1 min-h-0 overflow-auto">{children}</div>
    {footer && (
      <p className="text-[10px] text-slate-400 text-center px-3 py-2 border-t border-slate-200 shrink-0">
        {footer}
      </p>
    )}
  </div>
);

// Table classes
export const tableCls =
  "w-full text-xs text-left border-separate border-spacing-0";
export const thCls =
  "sticky top-0 z-20 bg-slate-100 px-3 py-2.5 font-semibold text-slate-600 border-b border-slate-200 whitespace-nowrap";
export const thSideCls =
  "sticky top-0 z-20 bg-slate-100 px-3 py-2.5 font-semibold text-slate-500 border-b border-slate-200";
export const trCls =
  "hover:bg-blue-50/60 transition-colors even:bg-slate-50/40";
export const tdCls = "px-3 py-2 border-b border-slate-100 whitespace-nowrap";
export const tdText = `${tdCls} text-slate-600`;
export const tdMono = `${tdCls} font-mono text-slate-700`;
export const tdStrong = `${tdCls} font-medium text-slate-800`;
export const tdIndex = `${tdCls} font-mono text-slate-400`;
export const tdDate = `${tdCls} font-mono text-[10px] text-slate-500`;

/** Empty-state row spanning the table. */
export const EmptyRow = ({
  colSpan,
  message = "No data found. Apply filters and click Query.",
}) => (
  <tr>
    <td colSpan={colSpan} className="py-16 text-center">
      <div className="flex flex-col items-center gap-3 text-slate-400">
        <PackageOpen className="w-12 h-12 opacity-20" strokeWidth={1.2} />
        <p className="text-sm">{message}</p>
      </div>
    </td>
  </tr>
);

/** Centred loader filling a panel. */
export const PanelLoader = ({ text = "Loading…" }) => (
  <div className="flex items-center justify-center h-full min-h-20 gap-2 text-blue-600">
    <Spinner cls="w-5 h-5" />
    <span className="text-sm">{text}</span>
  </div>
);

/** Overview-style segmented toggle (e.g. report type / tabs). */
export const ToggleGroup = ({ options, value, onChange }) => (
  <div className="flex items-center gap-1.5 flex-wrap">
    {options.map((o) => (
      <button
        key={o.value}
        onClick={() => onChange(o.value)}
        className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold normal-case tracking-normal rounded-lg border transition-all cursor-pointer ${
          value === o.value
            ? "bg-blue-600 text-white border-blue-600 shadow-sm"
            : "bg-white text-slate-600 border-slate-200 hover:border-blue-300 hover:text-blue-600"
        }`}
      >
        {o.label}
      </button>
    ))}
  </div>
);
