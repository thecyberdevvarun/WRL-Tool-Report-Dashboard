/**
 * Part Process – Production Report
 */
import { useState, useCallback, useMemo, useEffect } from "react";
import { useSelector } from "react-redux";
import axios from "axios";
import {
  FiSearch,
  FiCalendar,
  FiClock,
  FiFilter,
  FiLoader,
  FiDownload,
  FiPackage,
  FiBarChart2,
  FiChevronDown,
  FiGrid,
  FiFile,
  FiFileText,
  FiColumns,
  FiChevronLeft,
  FiChevronRight,
  FiChevronsLeft,
  FiChevronsRight,
  FiActivity,
  FiAlertTriangle,
  FiArrowUp,
  FiArrowDown,
} from "react-icons/fi";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import DateTimePicker from "../../../components/ui/DateTimePicker";
import toast from "react-hot-toast";
import {
  selectMaterials,
  getMaterialByModel,
  selectPlans,
  selectShifts,
} from "../../../redux/slices/masterConfigSlice";
import { isPunchingPart } from "../../../utils/productionLogic.js";
import {
  aggregateRecords,
  weightedOee,
  mapWithAbsTimes,
  selectWindowRecords,
  datesInRange,
  fmtYMD,
} from "../../../utils/partProcessMetrics.js";
import { PART_PROCESS_API } from "../../../utils/factoryOsClient";
import { getWrlLogoBase64 } from "../../../utils/reportLogo.js";

/* ==================================================================
 * 1. Date / time helpers
 * ================================================================== */
const toDisplayDate = (isoDate) => {
  if (!isoDate) return "-";
  const [y, m, d] = isoDate.split("-");
  return `${d}-${m}-${y}`;
};
const todayStr = () => fmtYMD(new Date());
const offsetDate = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return fmtYMD(d);
};


/* ==================================================================
 * 2. Tailwind-SAFE colour tokens
 * ------------------------------------------------------------------
 * CHANGE: the original used `bg-${color}-50` style template strings.
 * Tailwind's JIT scanner can't see runtime-built class names, so those
 * colours were silently purged in production builds. We map to full,
 * statically-analysable class strings instead.
 * ================================================================== */
const TONE = {
  slate: {
    card: "bg-slate-50 border-slate-200",
    text: "text-slate-700",
    sub: "text-slate-400",
    accent: "bg-slate-400",
  },
  blue: {
    card: "bg-blue-50 border-blue-200",
    text: "text-blue-600",
    sub: "text-blue-400",
    accent: "bg-blue-500",
  },
  violet: {
    card: "bg-violet-50 border-violet-200",
    text: "text-violet-600",
    sub: "text-violet-400",
    accent: "bg-violet-500",
  },
  indigo: {
    card: "bg-indigo-50 border-indigo-200",
    text: "text-indigo-600",
    sub: "text-indigo-400",
    accent: "bg-indigo-500",
  },
  cyan: {
    card: "bg-cyan-50 border-cyan-200",
    text: "text-cyan-600",
    sub: "text-cyan-400",
    accent: "bg-cyan-500",
  },
  emerald: {
    card: "bg-emerald-50 border-emerald-200",
    text: "text-emerald-600",
    sub: "text-emerald-400",
    accent: "bg-emerald-500",
  },
  amber: {
    card: "bg-amber-50 border-amber-200",
    text: "text-amber-600",
    sub: "text-amber-400",
    accent: "bg-amber-500",
  },
  rose: {
    card: "bg-rose-50 border-rose-200",
    text: "text-rose-500",
    sub: "text-rose-400",
    accent: "bg-rose-500",
  },
};
// OEE colour helpers
const oeeTextColor = (v) =>
  v >= 85 ? "text-emerald-600" : v >= 65 ? "text-amber-600" : "text-rose-500";
const oeeBgColor = (v) =>
  v >= 85
    ? "bg-emerald-50 border-emerald-200"
    : v >= 65
      ? "bg-amber-50 border-amber-200"
      : "bg-rose-50 border-rose-200";
const oeeBarColor = (v) =>
  v >= 85 ? "bg-emerald-500" : v >= 65 ? "bg-amber-500" : "bg-rose-500";

/* ==================================================================
 * 3. Component-quantity helper
 * ------------------------------------------------------------------
 * CHANGE: Component Qty is now the single source of truth for "how
 * much did we make". This helper converts a raw record's sheet `qty`
 * into component count using the master (sheets × components/sheet for
 * punching parts, otherwise 1:1).
 * ================================================================== */
const componentsPerUnit = (materials, model) => {
  const mat = getMaterialByModel(materials, model);
  if (mat && isPunchingPart(mat)) {
    const ns = Number(mat.noOfSheet) || 0;
    const cps = Number(mat.actualComponentsPerSheet) || 0;
    if (ns > 0 && cps > 0) return ns * cps;
  }
  return 1;
};


/* ==================================================================
 * 5. Reusable presentational pieces
 * ================================================================== */
const Spinner = ({ cls = "w-4 h-4" }) => (
  <FiLoader className={`animate-spin ${cls}`} />
);

const StatCard = ({
  icon: Icon,
  label,
  value,
  sub,
  tone = "slate",
  primary = false,
  delta,
}) => {
  const t = TONE[tone] || TONE.slate;
  return (
    <div
      className={`relative flex flex-col rounded-xl border ${t.card} px-3.5 py-3 overflow-hidden
      ${primary ? "sm:col-span-2 ring-1 ring-inset ring-blue-300/40" : ""}`}
    >
      <span className={`absolute left-0 top-0 h-full w-1 ${t.accent}`} />
      <div className="flex items-center justify-between">
        <span
          className={`text-[10px] font-semibold uppercase tracking-wide ${t.sub}`}
        >
          {label}
        </span>
        {Icon && <Icon className={`w-3.5 h-3.5 ${t.sub}`} />}
      </div>
      <div className="flex items-end gap-2 mt-1">
        <span
          className={`font-mono font-bold ${primary ? "text-2xl" : "text-lg"} ${t.text}`}
        >
          {value}
        </span>
        {delta != null && (
          <span
            className={`text-[10px] font-bold mb-1 flex items-center gap-0.5 ${delta >= 0 ? "text-emerald-600" : "text-rose-500"}`}
          >
            {delta >= 0 ? (
              <FiArrowUp className="w-3 h-3" />
            ) : (
              <FiArrowDown className="w-3 h-3" />
            )}
            {Math.abs(delta).toLocaleString()}
          </span>
        )}
      </div>
      {sub && <span className={`text-[10px] mt-0.5 ${t.sub}`}>{sub}</span>}
    </div>
  );
};

const SectionCard = ({ children, className = "" }) => (
  <div
    className={`bg-white rounded-xl border border-slate-200 shadow-sm ${className}`}
  >
    {children}
  </div>
);

const EmptyState = ({ icon: Icon = FiPackage, text }) => (
  <div className="flex flex-col items-center gap-2 text-slate-300 py-14">
    <Icon className="w-10 h-10 opacity-40" />
    <p className="text-sm text-slate-400 font-medium">{text}</p>
  </div>
);

// Delta badge (component-aware)
const Delta = ({ actual, plan }) => {
  if (!plan) return null;
  const diff = actual - plan;
  return (
    <span
      className={`text-[9px] font-bold ${diff >= 0 ? "text-emerald-600" : "text-rose-500"}`}
    >
      {diff >= 0 ? "▲" : "▼"}
      {Math.abs(diff).toLocaleString()}
    </span>
  );
};

/* ==================================================================
 * 6. Summary table column config
 * ------------------------------------------------------------------
 * CHANGE: table is now driven by a column config array. This powers
 * sorting, column-visibility toggles and CSV/Excel export from one
 * source of truth (no more duplicated header/cell/CSV definitions).
 * ================================================================== */
const safePct = (num, den) => (den > 0 ? Math.min(100, (num / den) * 100) : 0);
// null = not computable (no production / no Standard CT) → "—", never a fake 0%.
const fmtPct = (v) => (v == null ? "—" : `${v}%`);
const mins1 = (secs) => Math.round((secs || 0) / 6) / 10;

const buildColumns = (materials, showFormula) => [
  {
    key: "srNo",
    label: "Sr.",
    group: "info",
    sortable: true,
    always: true,
    align: "left",
    cell: (r) => (
      <span className="text-[11px] text-slate-400 font-mono">{r.srNo}</span>
    ),
    csv: (r) => r.srNo,
  },
  {
    key: "date",
    label: "Date",
    group: "info",
    sortable: true,
    align: "left",
    sortVal: (r) => r.dateFrom || "",
    cell: (r) => (
      <span className="text-xs font-mono text-slate-600 whitespace-nowrap">
        {r.dateFrom === r.dateTo
          ? toDisplayDate(r.dateFrom)
          : `${toDisplayDate(r.dateFrom)} → ${toDisplayDate(r.dateTo)}`}
      </span>
    ),
    csv: (r) =>
      r.dateFrom === r.dateTo ? r.dateFrom : `${r.dateFrom}..${r.dateTo}`,
  },
  {
    key: "startedAt",
    label: "Started",
    group: "info",
    sortable: true,
    align: "left",
    // "YYYY-MM-DD HH:MM:SS" sorts chronologically as text; planned-but-not-
    // produced rows ("Not Stated") get a far-future date so they sort after
    // every produced row (a symbol like "~" sorts BEFORE digits under
    // localeCompare, which put them at the top).
    sortVal: (r) =>
      r.isGhost || !/^\d{4}-\d{2}-\d{2}/.test(r.startedAt || "")
        ? "9999-12-31 23:59:59"
        : r.startedAt,
    cell: (r) => (
      <span className="text-[11px] font-mono text-slate-600 whitespace-nowrap">
        {r.startedAt || "-"}
      </span>
    ),
    csv: (r) => r.startedAt || "",
  },
  {
    key: "completedAt",
    label: "Completed",
    group: "info",
    sortable: true,
    align: "left",
    cell: (r) => (
      <span className="text-[11px] font-mono text-slate-600 whitespace-nowrap">
        {r.completedAt || "-"}
      </span>
    ),
    csv: (r) => r.completedAt || "",
  },
  {
    key: "sapCode",
    label: "SAP Code",
    group: "info",
    sortable: true,
    align: "left",
    cell: (r) => (
      <span className="font-mono font-bold text-blue-600 text-xs">
        {r.sapCode}
      </span>
    ),
    csv: (r) => r.sapCode,
  },
  {
    key: "itemDescription",
    label: "Item Description",
    group: "info",
    sortable: true,
    always: true,
    align: "left",
    wide: true,
    cell: (r) =>
      materials.some((m) => m.partName === r.itemDescription) ? (
        <span className="font-semibold text-blue-700 text-xs leading-snug block max-w-[240px]">
          {r.itemDescription}
        </span>
      ) : (
        <div className="max-w-[240px]">
          <span className="font-mono text-[11px] text-slate-600 block leading-snug">
            {r.itemDescription}
          </span>
          <span className="text-[9px] font-bold text-rose-500 flex items-center gap-0.5">
            <FiAlertTriangle className="w-2.5 h-2.5" /> Master not found
          </span>
        </div>
      ),
    csv: (r) => r.itemDescription,
  },
  {
    key: "sheetSapCode",
    label: "Sheet SAP Code",
    group: "info",
    sortable: true,
    align: "left",
    cell: (r) => (
      <span className="font-mono text-slate-500 text-xs">
        {r.sheetSapCode || "—"}
      </span>
    ),
    csv: (r) => r.sheetSapCode,
  },
  {
    key: "sheetDescription",
    label: "Sheet Description",
    group: "info",
    sortable: true,
    align: "left",
    wide: true,
    cell: (r) => (
      <span className="text-[11px] text-slate-500 leading-snug block max-w-[200px]">
        {r.sheetDescription || "—"}
      </span>
    ),
    csv: (r) => r.sheetDescription,
  },
  {
    key: "planQty",
    label: "Plan Qty",
    group: "qty",
    sortable: true,
    align: "center",
    cell: (r) => (
      <div className="text-center">
        <span className="font-mono font-semibold text-slate-700">
          {r.planQty.toLocaleString()}
        </span>
        {showFormula && (
          <div className="text-[9px] font-mono text-slate-400">
            {r.planQtyFromConfig
              ? "from Planning Config"
              : `${r.componentQty}×1.05 (estimated)`}
          </div>
        )}
      </div>
    ),
    csv: (r) => r.planQty,
  },
  {
    key: "componentQty",
    label: "Components Produced",
    group: "qty",
    sortable: true,
    always: true,
    align: "center",
    cell: (r) => (
      <div className="flex flex-col items-center gap-0.5">
        <span
          className={`font-bold font-mono text-sm ${r.componentQty >= r.planQty ? "text-emerald-600" : r.isPunching ? "text-violet-600" : "text-blue-500"}`}
        >
          {r.componentQty.toLocaleString()}
        </span>
        <Delta actual={r.componentQty} plan={r.planQty} />
        <div className="w-12 h-1 bg-slate-100 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full ${r.componentQty >= r.planQty ? "bg-emerald-500" : "bg-blue-500"}`}
            style={{ width: `${safePct(r.componentQty, r.planQty)}%` }}
          />
        </div>
        {showFormula &&
          r.isPunching &&
          r.noOfSheet > 0 &&
          r.compPerSheet > 0 && (
            <div className="text-[9px] font-mono text-slate-400">
              {r.noOfSheet}×{r.compPerSheet}×{r.actualQty}
            </div>
          )}
      </div>
    ),
    csv: (r) => r.componentQty,
  },
  {
    key: "actualQty",
    label: "Sheet Qty",
    group: "qty",
    sortable: true,
    align: "center",
    cell: (r) => (
      <span className="font-bold font-mono text-sm text-slate-600">
        {r.actualQty.toLocaleString()}
      </span>
    ),
    csv: (r) => r.actualQty,
  },
  {
    key: "reqTimeMins",
    label: "Required Time",
    group: "time",
    sortable: true,
    align: "center",
    cell: (r) => (
      <span className="font-mono text-violet-600 font-semibold">
        {r.reqTimeMins}
      </span>
    ),
    csv: (r) => r.reqTimeMins,
  },
  {
    key: "actualTimeMins",
    label: "Actual Time",
    group: "time",
    sortable: true,
    align: "center",
    cell: (r) => (
      <span
        className={`font-mono font-semibold ${r.actualTimeMins > r.reqTimeMins ? "text-amber-600" : "text-violet-600"}`}
      >
        {r.actualTimeMins}
      </span>
    ),
    csv: (r) => r.actualTimeMins,
  },
  {
    key: "totalDowntimeMins",
    label: "Downtime",
    group: "time",
    sortable: true,
    align: "center",
    cell: (r) => (
      <span className="font-mono font-semibold text-rose-600">
        {r.totalDowntimeMins} min
      </span>
    ),
    csv: (r) => r.totalDowntimeMins,
  },
  {
    key: "slowLoadingMins",
    label: "Slow Loading",
    group: "time",
    sortable: true,
    align: "center",
    cell: (r) => (
      <div className="text-center">
        <span
          className={`font-mono font-semibold ${r.slowLoadingMins > 0 ? "text-amber-600" : "text-slate-400"}`}
        >
          {r.slowLoadingMins} min
        </span>
        {showFormula && (
          <div className="text-[9px] font-mono text-slate-400 whitespace-nowrap">
            gaps ≤ 1 min, beyond {r.loadUnload}s allowance
          </div>
        )}
      </div>
    ),
    csv: (r) => r.slowLoadingMins,
  },
  {
    key: "unloggedStopMins",
    label: "Minor Stops",
    group: "time",
    sortable: true,
    align: "center",
    cell: (r) => (
      <div
        className="text-center"
        title={
          r.unloggedStops?.length
            ? r.unloggedStops
                .map((s) => `${s.from} → ${s.to}  (${s.mins} min)`)
                .join("\n")
            : undefined
        }
      >
        <span
          className={`font-mono font-semibold ${r.unloggedStopMins > 0 ? "text-orange-600" : "text-slate-400"}`}
        >
          {r.unloggedStopMins} min
        </span>
        {r.unloggedStopCount > 0 && (
          <div className="text-[9px] font-mono text-slate-400 whitespace-nowrap">
            {r.unloggedStopCount} stop{r.unloggedStopCount > 1 ? "s" : ""} · hover for times
          </div>
        )}
      </div>
    ),
    csv: (r) => r.unloggedStopMins,
  },
  {
    key: "totalTimeMins",
    label: "Total Time",
    group: "time",
    sortable: true,
    align: "center",
    cell: (r) => (
      <div className="text-center">
        <span className="font-mono font-bold text-slate-700">
          {r.totalTimeMins} min
        </span>
        {showFormula && (
          <div className="text-[9px] font-mono text-slate-400 whitespace-nowrap">
            {r.actualTimeMins} + {r.totalDowntimeMins} + {r.slowLoadingMins} +{" "}
            {r.unloggedStopMins}
          </div>
        )}
      </div>
    ),
    csv: (r) => r.totalTimeMins,
  },
  {
    key: "unloggedStopTimes",
    label: "Minor Stop Times",
    group: "time",
    sortable: false,
    align: "left",
    cell: (r) => (
      <span className="text-[10px] font-mono text-slate-500 whitespace-pre-line">
        {r.unloggedStops?.length
          ? r.unloggedStops.map((s) => `${s.from}–${s.to} (${s.mins})`).join("\n")
          : "—"}
      </span>
    ),
    csv: (r) =>
      (r.unloggedStops || [])
        .map((s) => `${s.from}-${s.to} (${s.mins} min)`)
        .join("; "),
  },
  {
    key: "definedCycleTime",
    label: "Standard CT",
    group: "ct",
    sortable: true,
    align: "center",
    cell: (r) => (
      <span className="font-mono font-semibold text-cyan-600">
        {r.definedCycleTime > 0 ? r.definedCycleTime : "-"}
      </span>
    ),
    csv: (r) => r.definedCycleTime,
  },
  {
    key: "sheetCycleTime",
    label: "Sheet CT",
    group: "ct",
    sortable: true,
    align: "center",
    cell: (r) => {
      const good = r.sheetCycleTime <= r.definedCycleTime;
      return (
        <div className="text-center">
          <span
            className={`font-mono font-bold ${good ? "text-emerald-600" : "text-amber-600"}`}
          >
            {r.sheetCycleTime > 0 ? r.sheetCycleTime : "-"}
          </span>
          {showFormula && r.isPunching && r.noOfSheet > 0 && (
            <div className="text-[9px] font-mono text-slate-400">
              {r.machineCycleSecs} ÷ {r.noOfSheet}
            </div>
          )}
        </div>
      );
    },
    csv: (r) => r.sheetCycleTime,
  },
  {
    key: "componentCycleTime",
    label: "Actual CT",
    group: "ct",
    sortable: true,
    align: "center",
    sortVal: (r) => r.componentCycleTime ?? -1,
    cell: (r) =>
      r.componentCycleTime != null ? (
        <div className="text-center">
          <span className="font-mono font-semibold text-indigo-600">
            {r.componentCycleTime}
          </span>
          {showFormula && (
            <div className="text-[9px] font-mono text-slate-400">
              ({r.machineCycleSecs}+{r.loadUnload}) ÷ ({r.compPerSheet}×
              {r.noOfSheet})
            </div>
          )}
        </div>
      ) : (
        <span className="text-slate-300 text-xs">—</span>
      ),
    csv: (r) => r.componentCycleTime ?? "",
  },
  {
    key: "accepted",
    label: "Accepted",
    group: "quality",
    sortable: true,
    align: "center",
    sortVal: (r) => r.accepted,
    cell: (r) => (
      <span className="font-bold font-mono text-emerald-600">
        {r.accepted.toLocaleString()}
      </span>
    ),
    csv: (r) => r.accepted,
  },
  {
    key: "rejected",
    label: "Rejected",
    group: "quality",
    sortable: true,
    align: "center",
    sortVal: (r) => r.rejects,
    cell: (r) => (
      <span className="font-bold font-mono text-rose-500">
        {r.rejects.toLocaleString()}
      </span>
    ),
    csv: (r) => r.rejects,
  },
  {
    key: "availability",
    label: "A (%)",
    group: "oee",
    sortable: true,
    align: "center",
    cell: (r) => (
      <div className="text-center font-mono font-semibold text-slate-600">
        {fmtPct(r.availability)}
        {showFormula && r.availability != null && (
          <div className="text-[9px] font-mono text-slate-400 whitespace-nowrap">
            {mins1(r.operatingSecs)} / ({mins1(r.operatingSecs)} + {mins1(r.downtimeTotalSecs)}) x 100
          </div>
        )}
      </div>
    ),
    csv: (r) => r.availability ?? "",
  },
  {
    key: "performance",
    label: "P (%)",
    group: "oee",
    sortable: true,
    align: "center",
    cell: (r) => (
      <div className="text-center font-mono font-semibold text-slate-600">
        {fmtPct(r.performance)}
        {showFormula && r.performance != null && (
          <div className="text-[9px] font-mono text-slate-400 whitespace-nowrap">
            ({r.componentQty} x {r.definedCycleTime}s) / {mins1(r.operatingSecs)} min x 100
          </div>
        )}
        {r.performance == null && r.componentQty > 0 && (
          <div className="text-[9px] text-slate-400 whitespace-nowrap">no Standard CT</div>
        )}
      </div>
    ),
    csv: (r) => r.performance ?? "",
  },
  {
    key: "quality",
    label: "Q (%)",
    group: "oee",
    sortable: true,
    align: "center",
    cell: (r) => (
      <div className="text-center font-mono font-semibold text-slate-600">
        {fmtPct(r.quality)}
        {showFormula && r.quality != null && (
          <div className="text-[9px] font-mono text-slate-400 whitespace-nowrap">
            {r.accepted} / {r.componentQty} x 100
          </div>
        )}
      </div>
    ),
    csv: (r) => r.quality ?? "",
  },
  {
    key: "oee",
    label: "OEE (%)",
    group: "oee",
    sortable: true,
    always: true,
    align: "center",
    cell: (r) =>
      r.oee == null ? (
        <span className="text-slate-300 text-xs">—</span>
      ) : (
      <div className="text-center">
        <div
          className={`inline-flex flex-col items-center px-2.5 py-1 rounded-lg border ${oeeBgColor(r.oee)}`}
        >
          <span
            className={`text-sm font-bold font-mono ${oeeTextColor(r.oee)}`}
          >
            {r.oee}%
          </span>
          <div className="w-10 h-1 bg-white/60 rounded-full overflow-hidden mt-0.5">
            <div
              className={`h-full rounded-full ${oeeBarColor(r.oee)}`}
              style={{ width: `${r.oee}%` }}
            />
          </div>
        </div>
        {showFormula && (
          <div className="text-[9px] font-mono text-slate-400 mt-0.5 whitespace-nowrap">
            {r.availability} x {r.performance} x {r.quality} / 10,000
          </div>
        )}
      </div>
    ),
    csv: (r) => r.oee ?? "",
  },
];

const GROUP_META = {
  info: { label: "Part Info", tone: "text-slate-600  bg-slate-100" },
  qty: { label: "Production Qty", tone: "text-blue-700   bg-blue-50" },
  time: { label: "Time (min)", tone: "text-violet-700 bg-violet-50" },
  ct: { label: "Cycle Time (s)", tone: "text-cyan-700   bg-cyan-50" },
  quality: { label: "Quality Log", tone: "text-emerald-700 bg-emerald-50" },
  oee: { label: "OEE (A × P × Q)", tone: "text-amber-700  bg-amber-50" },
};

// Collapse a column list into header-band segments [{group, count}].
const groupSpans = (cols) => {
  const segs = [];
  cols.forEach((c) => {
    const last = segs[segs.length - 1];
    if (last && last.group === c.group) last.count += 1;
    else segs.push({ group: c.group, count: 1 });
  });
  return segs;
};

/* ==================================================================
 * 7. Export helpers
 * ================================================================== */
// Which summary columns are additive (SUM) vs averaged (AVG) for footer rows.
const AGG_SUM = new Set([
  "planQty",
  "componentQty",
  "actualQty",
  "reqTimeMins",
  "actualTimeMins",
  "totalDowntimeMins",
  "slowLoadingMins",
  "unloggedStopMins",
  "totalTimeMins",
  "accepted",
  "rejected",
]);
const AGG_AVG = new Set(["availability", "performance", "quality", "oee"]);


const computeTotals = (rows, columns) => {
  const out = {};
  const weighted = weightedOee(rows);
  columns.forEach((c) => {
    if (AGG_SUM.has(c.key))
      out[c.key] = rows.reduce((s, r) => s + (Number(c.csv(r)) || 0), 0);
    else if (AGG_AVG.has(c.key)) out[c.key] = weighted[c.key];
    else out[c.key] = null;
  });
  return out;
};
const fmtTotal = (c, totals, first) => {
  if (first) return "TOTAL / AVG";
  if (AGG_SUM.has(c.key)) return Math.round(totals[c.key]).toLocaleString();
  if (AGG_AVG.has(c.key))
    return totals[c.key] == null ? "—" : `${Number(totals[c.key]).toFixed(1)}%`;
  return "";
};
const reportMeta = (start, end) => ({
  start,
  end,
  generated: new Date().toLocaleString(),
});

const csvEscape = (v) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const downloadBlob = (content, mime, filename) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type: mime }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
const exportCSV = (rows, columns) => {
  const cols = columns.filter((c) => c.csv);
  const header = cols.map((c) => csvEscape(c.label)).join(",");
  const body = rows
    .map((r) => cols.map((c) => csvEscape(c.csv(r))).join(","))
    .join("\n");
  downloadBlob(
    header + "\n" + body,
    "text/csv;charset=utf-8;",
    "production_report.csv",
  );
};
// Formatted Excel without extra deps: an HTML table with the ms-excel mime
// opens natively in Excel. Inline styles carry across as cell formatting:
// title banner, bold dark header, zebra rows, right-aligned numbers, totals row.
const exportExcel = async (rows, columns, meta) => {
  const logo = await getWrlLogoBase64();
  const cols = columns.filter((c) => c.csv);
  const segs = groupSpans(cols);
  const totals = computeTotals(rows, cols);
  const span = cols.length;
  // Two header rows, matching the PDF export: coloured group band + column labels.
  const groupTh = (s) =>
    `<th colspan="${s.count}" style="background:#e2e8f0;color:#1e293b;font-weight:bold;border:1px solid #1e293b;padding:5px;text-align:center">${(GROUP_META[s.group] || GROUP_META.info).label}</th>`;
  const th = (c) =>
    `<th style="background:#1e3a8a;color:#ffffff;font-weight:bold;border:1px solid #1e293b;padding:6px;text-align:${c.align === "center" ? "center" : "left"}">${c.label}</th>`;
  const td = (c, v) => {
    const num = v !== "" && v != null && !isNaN(parseFloat(v)) && isFinite(v);
    return `<td style="border:1px solid #cbd5e1;padding:4px;text-align:${num ? "right" : "left"}">${v ?? ""}</td>`;
  };
  const groupHead = `<tr>${segs.map(groupTh).join("")}</tr>`;
  const head = `<tr>${cols.map(th).join("")}</tr>`;
  const body = rows
    .map(
      (r, i) =>
        `<tr style="background:${i % 2 ? "#f1f5f9" : "#ffffff"}">${cols.map((c) => td(c, c.csv(r))).join("")}</tr>`,
    )
    .join("");
  const foot = `<tr>${cols
    .map(
      (c, i) =>
        `<td style="background:#dbeafe;font-weight:bold;border:1px solid #1e293b;padding:5px;text-align:${c.align === "center" ? "center" : "left"}">${fmtTotal(c, totals, i === 0)}</td>`,
    )
    .join("")}</tr>`;
  const logoCell = logo
    ? `<td style="width:90px;padding:6px"><img src="${logo}" width="80" height="40" /></td>`
    : "";
  const html = `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8">
    <style>table{border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:11px}</style></head>
    <body>
      <table><tr>${logoCell}<td colspan="${span}" style="font-size:15px;font-weight:bold;padding:8px;text-align:center">Part Process — Production Report</td></tr>
      <tr><td colspan="${span + (logo ? 1 : 0)}" style="font-size:10px;color:#475569;padding:0 8px 8px;text-align:center">${meta.start} → ${meta.end} · Generated ${meta.generated}</td></tr></table>
      <table border="1">${groupHead}${head}${body}${foot}</table>
    </body></html>`;
  downloadBlob(html, "application/vnd.ms-excel", "production_report.xls");
};

// Print-only report block (hidden on screen, shown only when printing/PDF).
// Direct PDF generation. Builds the document from data via jsPDF + autotable,
// so the output contains ONLY the report — no app sidebar/header/username,
// since we never capture the page DOM.
const exportPDF = async (rows, columns, meta) => {
  const logo = await getWrlLogoBase64();
  const cols = columns.filter((c) => c.csv);
  const segs = groupSpans(cols);
  const totals = computeTotals(rows, cols);

  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const marginX = 24;
  const titleX = logo ? marginX + 56 : marginX;

  if (logo) doc.addImage(logo, "PNG", marginX, 14, 44, 22);

  // Title + meta (plain ASCII to stay safe across PDF fonts)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("Part Process - Production Report", titleX, 28);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(110);
  doc.text(
    `${meta.start} to ${meta.end}   |   Generated ${meta.generated}   |   ${rows.length} parts`,
    titleX,
    42,
  );
  doc.setTextColor(0);

  // Two header rows: coloured group band + column labels
  const groupRow = segs.map((s) => ({
    content: (GROUP_META[s.group] || GROUP_META.info).label,
    colSpan: s.count,
    styles: {
      halign: "center",
      fillColor: [226, 232, 240],
      textColor: [30, 41, 59],
      fontStyle: "bold",
    },
  }));
  const labelRow = cols.map((c) => ({
    content: c.label,
    styles: { halign: c.align === "center" ? "center" : "left" },
  }));
  const body = rows.map((r) =>
    cols.map((c) => {
      const v = c.csv(r);
      return v == null ? "" : String(v);
    }),
  );
  const footRow = cols.map((c, i) => ({
    content: fmtTotal(c, totals, i === 0),
    styles: {
      halign: c.align === "center" ? "center" : "left",
      fontStyle: "bold",
    },
  }));
  const columnStyles = {};
  cols.forEach((c, i) => {
    columnStyles[i] = { halign: c.align === "center" ? "center" : "left" };
  });

  autoTable(doc, {
    head: [groupRow, labelRow],
    body,
    foot: [footRow],
    startY: 52,
    margin: { left: marginX, right: marginX },
    theme: "grid",
    styles: {
      fontSize: 7,
      cellPadding: 2.5,
      overflow: "linebreak",
      lineColor: [203, 213, 225],
      lineWidth: 0.4,
    },
    headStyles: {
      fillColor: [30, 58, 138],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      lineColor: [30, 41, 59],
    },
    footStyles: {
      fillColor: [219, 234, 254],
      textColor: [15, 23, 42],
      fontStyle: "bold",
      lineColor: [30, 41, 59],
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles,
    didDrawPage: (data) => {
      // page number footer
      const str = `Page ${doc.internal.getNumberOfPages()}`;
      doc.setFontSize(8);
      doc.setTextColor(120);
      doc.text(
        str,
        doc.internal.pageSize.getWidth() - marginX,
        doc.internal.pageSize.getHeight() - 12,
        { align: "right" },
      );
      doc.setTextColor(0);
    },
  });

  doc.save("production_report.pdf");
};

/* ==================================================================
 * 8. Main component
 * ================================================================== */
const PAGE_SIZES = [10, 25, 50, 100];
// Columns that still render normally on a "planned, not yet produced" ghost
// row (see aggregateRecords' ghostRows) — everything else shows a dash
// instead of a misleading zero, since there's no actual data to report yet.
const GHOST_VISIBLE_KEYS = new Set([
  "srNo",
  "date",
  "startedAt",
  "completedAt",
  "sapCode",
  "itemDescription",
  "sheetSapCode",
  "sheetDescription",
  "planQty",
]);

const PartProcessProductionReport = () => {
  const materials = useSelector(selectMaterials);
  const plans = useSelector(selectPlans);
  const shifts = useSelector(selectShifts);
  const shiftNames = useMemo(
    () => shifts.filter((s) => s.status).map((s) => s.shiftName),
    [shifts],
  );

  const [startTime, setStartTime] = useState(`${todayStr()} 08:00`);
  const [endTime, setEndTime] = useState(`${todayStr()} 20:00`);
  const [loading, setLoading] = useState(false);
  const [ydayLoading, setYdayLoading] = useState(false);
  const [todayLoading, setTodayLoading] = useState(false);
  const [records, setRecords] = useState([]);
  const [rawRecords, setRawRecords] = useState([]);
  const [dbQLogs, setDbQLogs] = useState([]);
  const [showRaw, setShowRaw] = useState(false);
  const [viewMode, setViewMode] = useState("summary"); // summary | detail

  // Table controls
  const [search, setSearch] = useState("");
  // Default: production order — the part made first is at the top.
  const [sortKey, setSortKey] = useState("startedAt");
  const [sortDir, setSortDir] = useState("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  // Sheet Qty + Sheet CT hidden by default; toggle on from the Columns menu.
  const [hiddenCols, setHiddenCols] = useState({
    actualQty: true,
    sheetCycleTime: true,
    sheetSapCode: true,
    sheetDescription: true,
    unloggedStopTimes: true,
  });
  const [colMenuOpen, setColMenuOpen] = useState(false);
  // Formula breakdown subtext under OEE/CT/Plan Qty cells — off by default to
  // keep the table compact; toggled on for anyone who wants to verify the math.
  const [showFormula, setShowFormula] = useState(false);

  // Advanced filters
  const [modelFilter, setModelFilter] = useState("ALL");
  const [shiftFilter, setShiftFilter] = useState("ALL");

  const isAnyLoading = loading || ydayLoading || todayLoading;

  /* ----- data fetch ----- */
  const fetchData = useCallback(async (start, end, setLoadFn) => {
    const startMs = new Date(start.replace(" ", "T") + ":00").getTime();
    const endMs = new Date(end.replace(" ", "T") + ":00").getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      toast.error("Invalid time range.");
      return;
    }

    setLoadFn(true);
    setRecords([]);
    setRawRecords([]);
    setPage(1);
    try {
      // EventDate in the DB is a plain calendar-date tag (whatever wall-clock
      // date the event actually happened on) — NOT shift-adjusted. An
      // overnight Shift 2's post-midnight tail is stored under the NEXT
      // calendar date already (sync_factoryos_part_process_events.py derives
      // it from the shift's own start/end window at write time), so no
      // "StartTime before the earliest shift start → bump the display date
      // +1 day" compensation is needed here anymore — EventDate + StartTime
      // is already the correct absolute timestamp. An earlier version of this
      // function DID apply that bump (to compensate for an older sync bug
      // that mistagged the tail under the previous day), which is exactly
      // what caused Started/Completed to show a day ahead of the Date column
      // once the sync-side bug was fixed — the bump was then double-applying.
      //
      // The set of dates to query must still be the raw calendar span of
      // [startMs, endMs), not a production-day-shifted range — otherwise the
      // tail's (correct) EventDate is never queried and silently drops.
      const dates = datesInRange(startMs, endMs);

      const res = await axios.get(`${PART_PROCESS_API}/records-range`, {
        params: { startDate: dates[0], endDate: dates[dates.length - 1] },
        withCredentials: true,
      });
      const allRows = res.data?.data ?? [];
      const allRaw = allRows.map((r) => {
        const date = String(r.EventDate).slice(0, 10);
        return { _fetchDate: date, _calDate: date, ...r };
      });

      // Shared window rule (utils/partProcessMetrics.js): records that start
      // in [startMs, endMs), downtime crossing an edge clipped to it.
      const filtered = selectWindowRecords(
        mapWithAbsTimes(allRows),
        startMs,
        endMs,
        shifts,
      ).sort((a, b) => b._absMs - a._absMs);

      setRecords(filtered);
      setRawRecords(allRaw);

      try {
        const qRes = await axios.get(`${PART_PROCESS_API}/quality-log`, {
          params: { startDate: dates[0], endDate: dates[dates.length - 1] },
          withCredentials: true,
        });
        setDbQLogs(qRes.data?.data ?? []);
      } catch {
        setDbQLogs([]);
      }

      const prodCount = filtered.filter((r) => r.state === "Production").length;
      toast.success(
        `${prodCount} production + ${filtered.length - prodCount} downtime records loaded`,
      );
    } catch (err) {
      setRecords([]);
      setDbQLogs([]);
      toast.error(
        err?.response?.data?.message || "Failed to fetch production records.",
      );
    } finally {
      setLoadFn(false);
    }
  }, [shifts]);

  const handleQuery = () => {
    if (!startTime || !endTime) {
      toast.error("Select a time range.");
      return;
    }
    fetchData(startTime, endTime, setLoading);
  };
  const handleToday = () => {
    const start = `${todayStr()} 08:00`;
    const end = `${offsetDate(1)} 08:00`;
    setStartTime(start);
    setEndTime(end);
    fetchData(start, end, setTodayLoading);
  };
  const handleYesterday = () => {
    const start = `${offsetDate(-1)} 08:00`;
    const end = `${todayStr()} 08:00`;
    setStartTime(start);
    setEndTime(end);
    fetchData(start, end, setYdayLoading);
  };

  // Default to Today's data on first load instead of sitting empty until a
  // quick filter is clicked.
  useEffect(() => {
    handleToday();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ----- filtered records (model / shift advanced filters) ----- */
  const filteredRecords = useMemo(
    () =>
      records.filter((r) => {
        if (modelFilter !== "ALL" && r.model !== modelFilter) return false;
        if (shiftFilter !== "ALL" && r.shift !== shiftFilter) return false;
        return true;
      }),
    [records, modelFilter, shiftFilter],
  );

  /* ----- quality log lookup (computed before summary so OEE Quality can use it) ----- */
  const qualityByPartName = useMemo(() => {
    const map = {};
    dbQLogs.forEach((e) => {
      const key = e.PartName || e.partName || e.Model || e.model || "";
      if (!key) return;
      if (!map[key]) map[key] = { inspected: 0, rejected: 0 };
      const insp = parseInt(e.InspectedQty ?? e.inspectedQty ?? 0, 10);
      const rej = parseInt(e.RejectedQty ?? e.rejectedQty ?? 0, 10);
      map[key].inspected = Math.max(map[key].inspected, insp);
      map[key].rejected += rej;
    });
    return map;
  }, [dbQLogs]);

  /* ----- aggregated summary — one row per date+shift+part, plus a
     "planned but not yet produced" row for any plan in the queried range
     that has no matching actual production (covers both "how did today's
     plan vs actual compare" and "what's still coming up" in one table) ----- */
  const queryDateFrom = startTime ? startTime.slice(0, 10) : null;
  const queryDateTo = endTime ? endTime.slice(0, 10) : null;
  const summary = useMemo(
    () =>
      aggregateRecords(
        filteredRecords,
        materials,
        qualityByPartName,
        plans,
        shiftNames,
        queryDateFrom,
        queryDateTo,
      ),
    [
      filteredRecords,
      materials,
      qualityByPartName,
      plans,
      shiftNames,
      queryDateFrom,
      queryDateTo,
    ],
  );

  /* ----- columns ----- */
  const columns = useMemo(
    () => buildColumns(materials, showFormula),
    [materials, showFormula],
  );
  const visibleColumns = useMemo(
    () => columns.filter((c) => !hiddenCols[c.key]),
    [columns, hiddenCols],
  );
  // Group-header spans — recomputed so colSpans track hidden columns.
  const groupSegments = useMemo(
    () => groupSpans(visibleColumns),
    [visibleColumns],
  );

  /* ----- search + sort + paginate ----- */
  const searchedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return summary;
    return summary.filter(
      (r) =>
        r.sapCode.toLowerCase().includes(q) ||
        r.itemDescription.toLowerCase().includes(q),
    );
  }, [summary, search]);

  const sortedRows = useMemo(() => {
    const col = columns.find((c) => c.key === sortKey);
    const getVal = col?.sortVal || ((r) => r[sortKey]);
    const arr = [...searchedRows].sort((a, b) => {
      const va = getVal(a),
        vb = getVal(b);
      if (typeof va === "string" || typeof vb === "string") {
        return String(va).localeCompare(String(vb));
      }
      return (va ?? 0) - (vb ?? 0);
    });
    if (sortDir === "desc") arr.reverse();
    return arr.map((r, i) => ({ ...r, srNo: i + 1 }));
  }, [searchedRows, sortKey, sortDir, columns]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(
    () => sortedRows.slice((safePage - 1) * pageSize, safePage * pageSize),
    [sortedRows, safePage, pageSize],
  );

  useEffect(() => {
    setPage(1);
  }, [search, modelFilter, shiftFilter, pageSize]);

  const toggleSort = (key) => {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  /* ----- totals (over the searched set, component-first) ----- */
  const totals = useMemo(() => {
    const rows = searchedRows;
    const sum = (f) => rows.reduce((s, r) => s + f(r), 0);
    return {
      planQty: sum((r) => r.planQty),
      componentQty: sum((r) => r.componentQty),
      actualQty: sum((r) => r.actualQty),
      rejects: sum((r) => r.rejects),
      accepted: sum((r) => r.accepted),
      lossMins: sum((r) => r.lossMins),
      totalDowntimeMins: sum((r) => r.totalDowntimeMins),
      slowLoadingMins: sum((r) => r.slowLoadingMins),
      unloggedStopMins: sum((r) => r.unloggedStopMins),
      totalTimeMins: sum((r) => r.totalTimeMins),
      idleMins: sum((r) => r.idleMins),
      // Time-weighted shift/period OEE (see weightedOee), not an average of
      // row percentages.
      ...weightedOee(rows),
      idealEnergyWh: sum((r) => r.idealEnergyWh),
      actualEnergyWh: sum((r) => r.actualEnergyWh),
    };
  }, [searchedRows]);

  // Sheet→component multiplier (cached); used by the Detail view's Components column.
  const compMultiplierMap = useMemo(() => {
    const m = new Map();
    return (model) => {
      if (!model) return 1;
      if (m.has(model)) return m.get(model);
      const v = componentsPerUnit(materials, model);
      m.set(model, v);
      return v;
    };
  }, [materials]);

  const hasData = summary.length > 0;
  const modelOptions = useMemo(() => {
    const s = new Set();
    records.forEach((r) => {
      if (r.model) s.add(r.model);
    });
    return [...s].sort();
  }, [records]);
  const shiftOptions = useMemo(() => {
    const s = new Set();
    records.forEach((r) => {
      if (r.shift) s.add(r.shift);
    });
    return [...s].sort();
  }, [records]);

  /* ================================================================
   * 10. Render
   * ================================================================ */
  return (
    <div className="h-full flex flex-col bg-slate-100 overflow-hidden">
      {/* ---------- HEADER ---------- */}
      <div className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 sm:px-5 py-3 flex items-center justify-between shadow-sm shrink-0 flex-wrap gap-3">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-slate-800 leading-tight">
            Part Process — Production Report
          </h1>
          <p className="text-[11px] text-slate-400">
            Component Qty · OEE · Cycle Time
          </p>
        </div>
        {hasData && (
          <div className="flex items-center gap-2 flex-wrap">
            <StatCard
              icon={FiFile}
              label="Planned Qty"
              value={totals.planQty.toLocaleString()}
              tone="indigo"
            />
            <StatCard
              icon={FiGrid}
              label="Components Produced"
              value={totals.componentQty.toLocaleString()}
              tone="violet"
            />
            <StatCard
              icon={FiPackage}
              label="Sheets"
              value={totals.actualQty.toLocaleString()}
              tone="blue"
            />
            <StatCard
              icon={FiAlertTriangle}
              label="Rejects"
              value={totals.rejects.toLocaleString()}
              tone="rose"
            />
            <StatCard
              icon={FiClock}
              label="Downtime"
              value={`${totals.totalDowntimeMins} min`}
              tone="amber"
            />
            <StatCard
              icon={FiClock}
              label="Minor Stops"
              value={`${Math.round(totals.unloggedStopMins)} min`}
              sub={`+ ${Math.round(totals.slowLoadingMins)} min slow loading`}
              tone="amber"
            />
            <StatCard
              icon={FiActivity}
              label="OEE"
              value={totals.oee == null ? "—" : `${totals.oee}%`}
              sub={
                totals.availability == null
                  ? undefined
                  : `A ${totals.availability}% · P ${totals.performance ?? "—"}% · Q ${totals.quality ?? "—"}%`
              }
              tone="emerald"
            />
          </div>
        )}
      </div>

      {/* ---------- BODY (screen only) ---------- */}
      <div className="flex-1 overflow-auto p-3 sm:p-4 flex flex-col gap-3">
        {/* ----- FILTERS ----- */}
        <SectionCard className="p-4 shrink-0">
          <div className="flex items-center gap-1.5 mb-3">
            <FiFilter className="w-3 h-3 text-slate-400" />
            <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest">
              Filters
            </span>
          </div>
          <div className="flex flex-wrap gap-3 items-end">
            <div className="min-w-[160px] flex-1">
              <DateTimePicker
                label="Start Time"
                name="start"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
              />
            </div>
            <div className="min-w-[160px] flex-1">
              <DateTimePicker
                label="End Time"
                name="end"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
              />
            </div>
            {/* advanced: model / shift */}
            <div className="min-w-[150px]">
              <label className="block text-[10px] font-semibold text-slate-400 uppercase tracking-wide mb-1">
                Model
              </label>
              <select
                value={modelFilter}
                onChange={(e) => setModelFilter(e.target.value)}
                className="w-full text-xs border border-slate-200 rounded-lg px-2 py-2 bg-white text-slate-600 focus:ring-2 focus:ring-blue-200 outline-none"
              >
                <option value="ALL">All models</option>
                {modelOptions.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-[120px]">
              <label className="block text-[10px] font-semibold text-slate-400 uppercase tracking-wide mb-1">
                Shift
              </label>
              <select
                value={shiftFilter}
                onChange={(e) => setShiftFilter(e.target.value)}
                className="w-full text-xs border border-slate-200 rounded-lg px-2 py-2 bg-white text-slate-600 focus:ring-2 focus:ring-blue-200 outline-none"
              >
                <option value="ALL">All shifts</option>
                {shiftOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex gap-2 pb-0.5 shrink-0 flex-wrap">
              <button
                onClick={handleYesterday}
                disabled={isAnyLoading}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all ${isAnyLoading ? "bg-slate-200 text-slate-400 cursor-not-allowed" : "bg-amber-500 hover:bg-amber-600 text-white"}`}
              >
                {ydayLoading ? (
                  <Spinner />
                ) : (
                  <FiCalendar className="w-3.5 h-3.5" />
                )}{" "}
                Yesterday
              </button>
              <button
                onClick={handleToday}
                disabled={isAnyLoading}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all ${isAnyLoading ? "bg-slate-200 text-slate-400 cursor-not-allowed" : "bg-emerald-600 hover:bg-emerald-700 text-white"}`}
              >
                {todayLoading ? (
                  <Spinner />
                ) : (
                  <FiClock className="w-3.5 h-3.5" />
                )}{" "}
                Today
              </button>
              <button
                onClick={handleQuery}
                disabled={isAnyLoading}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all ${isAnyLoading ? "bg-slate-200 text-slate-400 cursor-not-allowed" : "bg-blue-600 hover:bg-blue-700 text-white shadow-sm shadow-blue-200"}`}
              >
                {loading ? <Spinner /> : <FiSearch className="w-3.5 h-3.5" />}{" "}
                {loading ? "Loading…" : "Query"}
              </button>
            </div>
          </div>
        </SectionCard>

        {/* ----- VIEW TABS + EXPORT ----- */}
        <div className="flex items-center justify-between gap-3 shrink-0 flex-wrap">
          <div className="flex gap-1 bg-white rounded-xl border border-slate-200 shadow-sm p-1 flex-wrap">
            {[["summary", FiBarChart2, "Summary"]].map(
              ([mode, Icon, label]) => (
                <button
                  key={mode}
                  onClick={() => setViewMode(mode)}
                  className={`flex items-center gap-1.5 px-3 sm:px-4 py-1.5 text-xs font-semibold rounded-lg transition-all ${viewMode === mode ? "bg-blue-600 text-white shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
                >
                  <Icon className="w-3.5 h-3.5" />{" "}
                  <span className="hidden sm:inline">{label}</span>
                </button>
              ),
            )}
          </div>
          {hasData && (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => exportCSV(sortedRows, visibleColumns)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600"
              >
                <FiDownload className="w-3.5 h-3.5" /> CSV
              </button>
              <button
                onClick={() =>
                  exportExcel(
                    sortedRows,
                    visibleColumns,
                    reportMeta(startTime, endTime),
                  )
                }
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-emerald-600"
              >
                <FiFileText className="w-3.5 h-3.5" /> Excel
              </button>
              <button
                onClick={() =>
                  exportPDF(
                    sortedRows,
                    visibleColumns,
                    reportMeta(startTime, endTime),
                  )
                }
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-rose-600"
              >
                <FiFile className="w-3.5 h-3.5" /> PDF
              </button>
            </div>
          )}
        </div>

        {/* ================= SUMMARY TABLE ================= */}
        {viewMode === "summary" && (
          <SectionCard className="overflow-hidden flex flex-col flex-1">
            {/* table toolbar */}
            <div className="flex items-center justify-between gap-3 px-3 py-2.5 border-b border-slate-100 flex-wrap">
              <div className="relative">
                <FiSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search SAP code / description…"
                  className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg w-56 focus:ring-2 focus:ring-blue-200 outline-none"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-400">
                  {sortedRows.length} rows
                </span>
                <button
                  onClick={() => setShowFormula((v) => !v)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all ${showFormula ? "bg-blue-600 border-blue-600 text-white" : "border-slate-200 bg-white hover:bg-slate-50 text-slate-600"}`}
                >
                  Show Formula
                </button>
                <div className="relative">
                  <button
                    onClick={() => setColMenuOpen((v) => !v)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600"
                  >
                    <FiColumns className="w-3.5 h-3.5" /> Columns{" "}
                    <FiChevronDown className="w-3 h-3" />
                  </button>
                  {colMenuOpen && (
                    <div className="absolute right-0 mt-1 z-30 bg-white border border-slate-200 rounded-lg shadow-lg p-2 w-56 max-h-72 overflow-auto">
                      {columns.map((c) => (
                        <label
                          key={c.key}
                          className={`flex items-center gap-2 px-2 py-1 text-xs rounded hover:bg-slate-50 ${c.always ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
                        >
                          <input
                            type="checkbox"
                            disabled={c.always}
                            checked={!hiddenCols[c.key]}
                            onChange={() =>
                              setHiddenCols((h) => ({
                                ...h,
                                [c.key]: !h[c.key],
                              }))
                            }
                          />
                          {c.label}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="overflow-auto">
              <table className="border-separate border-spacing-0 w-full">
                <thead className="sticky top-0 z-10">
                  {/* grouped header band */}
                  <tr>
                    {groupSegments.map((s, i) => {
                      const g = GROUP_META[s.group] || GROUP_META.info;
                      return (
                        <th
                          key={`${s.group}-${i}`}
                          colSpan={s.count}
                          className={`px-2 py-1.5 text-[10px] font-bold border-b border-r border-slate-300 text-center ${g.tone}`}
                        >
                          {g.label}
                        </th>
                      );
                    })}
                  </tr>
                  {/* sortable single-row header with group colour accents */}
                  <tr>
                    {visibleColumns.map((c) => {
                      const g = GROUP_META[c.group] || GROUP_META.info;
                      const active = sortKey === c.key;
                      return (
                        <th
                          key={c.key}
                          onClick={() => c.sortable && toggleSort(c.key)}
                          className={`px-2.5 py-2 text-[10px] font-semibold border-b border-r border-slate-200 whitespace-nowrap align-middle ${g.tone} ${c.align === "center" ? "text-center" : "text-left"} ${c.sortable ? "cursor-pointer select-none hover:brightness-95" : ""} ${c.wide ? "min-w-[150px]" : ""}`}
                        >
                          <span className="inline-flex items-center gap-1">
                            {c.label}
                            {c.sortable &&
                              (active ? (
                                sortDir === "asc" ? (
                                  <FiArrowUp className="w-3 h-3" />
                                ) : (
                                  <FiArrowDown className="w-3 h-3" />
                                )
                              ) : (
                                <FiChevronDown className="w-2.5 h-2.5 opacity-30" />
                              ))}
                          </span>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {isAnyLoading ? (
                    <tr>
                      <td
                        colSpan={visibleColumns.length}
                        className="py-14 text-center"
                      >
                        <div className="flex justify-center items-center gap-2 text-slate-400">
                          <Spinner cls="w-5 h-5 text-blue-500" />
                          <span className="text-sm">
                            Computing production summary…
                          </span>
                        </div>
                      </td>
                    </tr>
                  ) : pagedRows.length > 0 ? (
                    pagedRows.map((r) => (
                      <tr
                        key={`${r.dateFrom}|${r.shift}|${r.sapCode}|${r.srNo}`}
                        className={`hover:bg-blue-50/30 transition-colors even:bg-slate-50/30 ${r.isGhost ? "bg-slate-50/60" : ""}`}
                      >
                        {visibleColumns.map((c) => (
                          <td
                            key={c.key}
                            className={`px-2.5 py-2.5 border-b border-r border-slate-100 ${c.align === "center" ? "text-center" : ""}`}
                          >
                            {r.isGhost && !GHOST_VISIBLE_KEYS.has(c.key) ? (
                              <span className="text-slate-300 text-xs">—</span>
                            ) : (
                              c.cell(r)
                            )}
                          </td>
                        ))}
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan={visibleColumns.length}
                        className="py-14 text-center"
                      >
                        <EmptyState text="No matching rows" />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* pagination */}
            {sortedRows.length > 0 && (
              <div className="flex items-center justify-between gap-3 px-3 py-2.5 border-t border-slate-100 flex-wrap">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  Rows per page
                  <select
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                    className="border border-slate-200 rounded px-1.5 py-1 text-xs outline-none"
                  >
                    {PAGE_SIZES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <span>
                    · {(safePage - 1) * pageSize + 1}-
                    {Math.min(safePage * pageSize, sortedRows.length)} of{" "}
                    {sortedRows.length}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setPage(1)}
                    disabled={safePage === 1}
                    className="p-1.5 rounded border border-slate-200 disabled:opacity-30 hover:bg-slate-50"
                  >
                    <FiChevronsLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={safePage === 1}
                    className="p-1.5 rounded border border-slate-200 disabled:opacity-30 hover:bg-slate-50"
                  >
                    <FiChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 text-xs text-slate-600">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safePage === totalPages}
                    className="p-1.5 rounded border border-slate-200 disabled:opacity-30 hover:bg-slate-50"
                  >
                    <FiChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setPage(totalPages)}
                    disabled={safePage === totalPages}
                    className="p-1.5 rounded border border-slate-200 disabled:opacity-30 hover:bg-slate-50"
                  >
                    <FiChevronsRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </SectionCard>
        )}
      </div>
    </div>
  );
};

export default PartProcessProductionReport;
