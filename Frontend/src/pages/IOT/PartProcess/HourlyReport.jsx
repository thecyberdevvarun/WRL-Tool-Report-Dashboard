import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { Bar } from "react-chartjs-2";
import {
  Chart as ChartJS,
  BarElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
} from "chart.js";
import {
  Search,
  Calendar,
  Clock,
  Filter,
  Loader2,
  PackageOpen,
  BarChart2,
  List,
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  ArrowLeft,
} from "lucide-react";
import DateTimePicker from "../../../components/ui/DateTimePicker";
import toast from "react-hot-toast";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { mapWithAbsTimes, selectWindowRecords, isBreakRecord } from "../../../utils/partProcessMetrics.js";
import { PART_PROCESS_API } from "../../../utils/factoryOsClient";
import {
  selectMaterials,
  selectShifts,
  getMaterialByModel,
  extractSapCode,
  toMins,
} from "../../../redux/slices/masterConfigSlice";
import { componentQtyFromMachine, isPlaceholderStroke, mergeIntervals } from "../../../utils/productionLogic.js";
import {
  exportSectionsToExcel,
  exportMultiSectionPDF,
} from "../../../utils/reportExport.js";

ChartJS.register(BarElement, CategoryScale, LinearScale, Tooltip, Legend);

const pad = (n) => (n < 10 ? "0" + n : n);

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const offsetDate = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const Spinner = ({ cls = "w-4 h-4" }) => (
  <Loader2 className={`animate-spin ${cls}`} />
);


const EXPORT_COLUMNS = [
  { label: "Shift", align: "left", value: (r) => r.shift },
  { label: "Hour", align: "center", value: (r) => r.label },
  { label: "Sheet Qty", align: "center", value: (r) => r.qty },
  { label: "Target", align: "center", value: (r) => r.target ?? "" },
  { label: "Component Qty", align: "center", value: (r) => r.componentQty },
  { label: "Achieved %", align: "center", value: (r) => (r.achievedPct == null ? "" : `${r.achievedPct}%`) },
  { label: "Production Events", align: "center", value: (r) => r.prodCount },
  { label: "Downtime Events", align: "center", value: (r) => r.downtimeCount },
  {
    label: "Downtime (min)",
    align: "center",
    value: (r) => Math.round(r.downtimeSecs / 60),
  },
];

const MODEL_BREAKDOWN_COLUMNS = [
  { label: "Time", align: "left", value: (r) => r.time },
  { label: "Model Name", align: "left", value: (r) => r.modelName },
  { label: "Count", align: "center", value: (r) => r.count },
];

const PART_TOTAL_COLUMNS = [
  { label: "Part Name", align: "left", value: (r) => r.name },
  { label: "Total", align: "center", value: (r) => r.total },
  { label: "Accepted", align: "center", value: (r) => r.accepted },
  { label: "Rejected", align: "center", value: (r) => r.rejected },
];

const secsToMMSS = (s) => {
  const secs = Math.round(s || 0);
  return `${pad(Math.floor(secs / 60))}:${pad(secs % 60)}`;
};

// Sum of hourly targets (null when no hour has a target) and achieved %.
const sumTarget = (rows) =>
  rows.some((r) => r.target != null) ? rows.reduce((s, r) => s + (r.target || 0), 0) : null;
const pctOf = (actual, target) =>
  target > 0 ? `${Math.round((actual / target) * 1000) / 10}%` : "—";

// Resolve which configured shift an HH:MM time belongs to.
// Overrides API shift names (which may include "Break", "Lunch", "Dinner")
// so those intervals are grouped into their parent shift.
const resolveShift = (startTimeHHMM, configShifts) => {
  if (!startTimeHHMM || !configShifts?.length) return null;
  const t = toMins(startTimeHHMM.substring(0, 5)); // minutes since midnight
  return (
    configShifts.find((s) => {
      const s0 = toMins(s.startTime);
      let e0 = toMins(s.endTime);
      if (e0 <= s0) e0 += 1440; // overnight shift crosses midnight
      const tc = t < s0 ? t + 1440 : t; // handle overnight wrap
      return tc >= s0 && tc < e0;
    }) ?? null
  );
};

const PartProcessHourlyReport = () => {
  const navigate = useNavigate();
  const materials = useSelector(selectMaterials);
  const allShifts = useSelector(selectShifts);
  const configShifts = useMemo(() => allShifts.filter((s) => s.status), [allShifts]);
  const realShiftNames = useMemo(() => configShifts.map((s) => s.shiftName), [configShifts]);
  const [startTime, setStartTime] = useState(`${todayStr()} 08:00`);
  const [endTime, setEndTime] = useState(`${todayStr()} 20:00`);
  const [loading, setLoading] = useState(false);
  const [ydayLoading, setYdayLoading] = useState(false);
  const [todayLoading, setTodayLoading] = useState(false);
  const [records, setRecords] = useState([]);
  // The queried window — the hourly target only counts minutes inside it.
  const [queryWindow, setQueryWindow] = useState(null);
  const [rawRecords, setRawRecords] = useState([]);
  const [dbQLogs, setDbQLogs] = useState([]);
  const [showRaw, setShowRaw] = useState(false);
  const trendChartRef = useRef(null);
  const partCountChartRef = useRef(null);

  const fetchData = useCallback(async (start, end, setLoadFn) => {
    setLoadFn(true);
    setRecords([]);
    setRawRecords([]);
    try {
      const startDate = start.split(" ")[0];
      const endDate = end.split(" ")[0];

      const res = await axios.get(`${PART_PROCESS_API}/records-range`, {
        params: { startDate, endDate },
        withCredentials: true,
      });
      const allRows = res.data?.data ?? [];

      // Shared window rule (utils/partProcessMetrics.js), same as the
      // Production Report: records that START in [start, end) — the end is
      // exclusive, so a 20:00:00 event isn't counted in an 08:00–20:00 query
      // — with downtime crossing an edge clipped; placeholder "strokes" are
      // dropped.
      const startMs = new Date(start.replace(" ", "T") + ":00").getTime();
      const endMs = new Date(end.replace(" ", "T") + ":00").getTime();
      const allRaw = allRows.map((r) => ({ _fetchDate: String(r.EventDate).slice(0, 10), ...r }));
      const allMapped = selectWindowRecords(mapWithAbsTimes(allRows), startMs, endMs, configShifts)
        .filter((r) => !isPlaceholderStroke(r));

      setRecords(allMapped);
      setQueryWindow({ startMs, endMs });
      setRawRecords(allRaw);

      try {
        const qRes = await axios.get(`${PART_PROCESS_API}/quality-log`, {
          params: { startDate, endDate },
          withCredentials: true,
        });
        setDbQLogs(qRes.data?.data ?? []);
      } catch {
        setDbQLogs([]);
      }

      toast.success(
        `${allMapped.length} records loaded (${allRaw.length} raw)`,
      );
    } catch {
      toast.error("Failed to fetch data.");
    } finally {
      setLoadFn(false);
    }
  }, [configShifts]);

  const handleQuery = () => {
    if (!startTime || !endTime) {
      toast.error("Please select a time range.");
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

  const isAnyLoading = loading || ydayLoading || todayLoading;

  // Aggregate records by SHIFT + HOUR, sorted by shift name then hour
  const hourlyData = useMemo(() => {
    const map = {};
    records.forEach((r) => {
      if (!r.startTime) return;
      const hour = parseInt(r.startTime.split(":")[0], 10);

      // Resolve the correct shift from Shift Config (groups breaks/meals into parent shift)
      const matchedShift = resolveShift(r.startTime, configShifts);
      const shiftName = matchedShift?.shiftName || r.shift || "—";

      const key = `${shiftName}__${hour}`; // compound key: shift + hour
      if (!map[key]) {
        map[key] = {
          key,
          hour,
          shift: shiftName,
          label: `${pad(hour)}:00`,
          qty: 0,
          componentQty: 0,
          prodCount: 0,
          downtimeCount: 0,
          downtimeSecs: 0,
          models: new Map(),
        };
      }
      if (r.state === "Production") {
        const rQty = r.qty ?? 0;
        map[key].qty += rQty;
        map[key].prodCount += 1;
        const mat = getMaterialByModel(materials, r.model);
        const rCompQty = Math.round(componentQtyFromMachine(rQty, mat));
        map[key].componentQty += rCompQty;
        const name =
          mat?.partName || r.model || extractSapCode(r.model) || "Unknown";
        const prev = map[key].models.get(name) || { matched: !!mat, qty: 0 };
        map[key].models.set(name, { matched: !!mat, qty: prev.qty + rCompQty });
      } else if (r.state === "Downtime" && !isBreakRecord(r, realShiftNames)) {
        map[key].downtimeCount += 1;
      }
    });

    // Downtime minutes: overlapping/nested stops merged first (counted once,
    // same as the Production Report), break time excluded, then each merged
    // stop split across the clock hours it actually covers.
    const merged = mergeIntervals(
      records
        .filter((r) => r.state === "Downtime" && !isBreakRecord(r, realShiftNames) && r._absMs != null)
        .map((r) => ({ start: r._absMs, end: Math.max(r._absMs, r._absMsEnd ?? r._absMs) })),
    );
    merged.forEach(({ start: s0, end: e0 }) => {
      let s = s0;
      while (s < e0) {
        const d = new Date(s);
        const hourEnd = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1).getTime();
        const segEnd = Math.min(e0, hourEnd);
        const hhmm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
        const shiftName = resolveShift(hhmm, configShifts)?.shiftName || "—";
        const key = `${shiftName}__${d.getHours()}`;
        if (!map[key]) {
          map[key] = {
            key, hour: d.getHours(), shift: shiftName, label: `${pad(d.getHours())}:00`,
            qty: 0, componentQty: 0, prodCount: 0, downtimeCount: 0, downtimeSecs: 0, models: new Map(),
          };
        }
        map[key].downtimeSecs += (segEnd - s) / 1000;
        s = segEnd;
      }
    });
    // ── Target (components) per hour, from Standard CT ────────────────────
    // For every clock hour of the queried window:
    //   available = minutes of that hour inside the window, minus scheduled
    //               break time (Shift Break / Lunch / Dinner events);
    //   target    = available ÷ the running part's Standard CT. When several
    //               parts ran in the hour, the hour is split by each part's
    //               share of stroke time. An hour with no stroke uses the part
    //               that was on the machine (last one before, else next one).
    //   Parts with no Standard CT add no target (shown as "—").
    if (queryWindow) {
      const strokes = records
        .filter((r) => r.state === "Production" && r._absMs != null && r._absMsEnd != null)
        .sort((a, b) => a._absMs - b._absMs);
      const breaks = mergeIntervals(
        records
          .filter((r) => isBreakRecord(r, realShiftNames) && r._absMs != null)
          .map((r) => ({ start: r._absMs, end: Math.max(r._absMs, r._absMsEnd ?? r._absMs) })),
      );
      const overlap = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
      const stdCtOf = (model) => Number(getMaterialByModel(materials, model)?.definedComponentCycleTime) || 0;
      const first = new Date(queryWindow.startMs);
      let h0 = new Date(first.getFullYear(), first.getMonth(), first.getDate(), first.getHours()).getTime();
      for (; h0 < queryWindow.endMs; h0 += 3600000) {
        const h1 = h0 + 3600000;
        const winSecs = overlap(h0, h1, queryWindow.startMs, queryWindow.endMs) / 1000;
        if (winSecs <= 0) continue;
        const breakSecs = breaks.reduce((s, b) => s + overlap(h0, h1, Math.max(b.start, queryWindow.startMs), Math.min(b.end, queryWindow.endMs)), 0) / 1000;
        const availSecs = Math.max(0, winSecs - breakSecs);
        // stroke time per part in this hour
        const byModel = new Map();
        strokes.forEach((s) => {
          const secs = overlap(h0, h1, s._absMs, s._absMsEnd) / 1000;
          if (secs > 0 && s.model) byModel.set(s.model, (byModel.get(s.model) || 0) + secs);
        });
        if (!byModel.size) {
          const before = [...strokes].reverse().find((s) => s._absMs < h0);
          const after = strokes.find((s) => s._absMs >= h1);
          const m = (before || after)?.model;
          if (m) byModel.set(m, 1);
        }
        const totalSecs = [...byModel.values()].reduce((s, v) => s + v, 0);
        let target = 0;
        let hasStd = false;
        byModel.forEach((secs, model) => {
          const ct = stdCtOf(model);
          if (ct > 0) {
            hasStd = true;
            target += ((secs / totalSecs) * availSecs) / ct;
          }
        });
        const d = new Date(h0);
        const hhmm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
        const shiftName = resolveShift(hhmm, configShifts)?.shiftName || "—";
        const key = `${shiftName}__${d.getHours()}`;
        if (!map[key]) {
          map[key] = {
            key, hour: d.getHours(), shift: shiftName, label: `${pad(d.getHours())}:00`,
            qty: 0, componentQty: 0, prodCount: 0, downtimeCount: 0, downtimeSecs: 0, models: new Map(),
          };
        }
        map[key].availableSecs = (map[key].availableSecs || 0) + availSecs;
        if (hasStd) map[key].target = (map[key].target || 0) + target;
      }
    }

    // Sort: shift name alphabetically (Shift 1 → Shift 2 → Shift 3), then hour asc
    return Object.values(map)
      .map((row) => ({
        ...row,
        componentQty: Math.round(row.componentQty),
        target: row.target != null ? Math.round(row.target) : null,
        achievedPct:
          row.target > 0 ? Math.round((row.componentQty / row.target) * 1000) / 10 : null,
      }))
      .sort((a, b) => {
        const sc = a.shift.localeCompare(b.shift);
        return sc !== 0 ? sc : a.hour - b.hour;
      });
  }, [records, materials, configShifts, realShiftNames, queryWindow]);

  const totalQty = useMemo(
    () => hourlyData.reduce((s, r) => s + r.qty, 0),
    [hourlyData],
  );

  // ── Quality log aggregated by part name (MAX inspected, SUM rejected) ─────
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

  // ── Parts × Hour matrix for the dedicated breakdown section ──────────────
  const partsMatrix = useMemo(() => {
    if (!hourlyData.length) return { parts: [], hours: [] };
    // Collect all unique parts across all hours
    const partMap = new Map(); // name → { matched, total }
    hourlyData.forEach((row) => {
      row.models.forEach((info, name) => {
        const prev = partMap.get(name) || { matched: info.matched, total: 0 };
        partMap.set(name, {
          matched: info.matched,
          total: prev.total + info.qty,
        });
      });
    });
    // Sort by total qty descending
    const parts = [...partMap.entries()].sort(
      (a, b) => b[1].total - a[1].total,
    );
    const hours = hourlyData.map((r) => ({ label: r.label, hour: r.hour }));
    // Helper: qty of a part in a specific hour
    const getQty = (partName, hour) =>
      hourlyData.find((r) => r.hour === hour)?.models.get(partName)?.qty ?? 0;
    return { parts, hours, getQty };
  }, [hourlyData]);

  // ── Part Total Count bar chart ────────────────────────────────────────────
  const partCountChart = useMemo(() => {
    if (!partsMatrix.parts.length) return null;
    const wrap = (n) =>
      n.split(" ").reduce(
        (acc, w) => {
          const last = acc[acc.length - 1] || "";
          if (last.length + w.length < 20) {
            acc[acc.length - 1] = last ? `${last} ${w}` : w;
          } else acc.push(w);
          return acc;
        },
        [""],
      );

    return {
      data: {
        labels: partsMatrix.parts.map(([name]) => wrap(name)),
        datasets: [
          {
            label: "Total Count",
            data: partsMatrix.parts.map(([, info]) => info.total),
            backgroundColor: partsMatrix.parts.map(([, info]) =>
              info.matched ? "rgba(34,197,94,0.75)" : "rgba(239,68,68,0.55)",
            ),
            borderColor: partsMatrix.parts.map(([, info]) =>
              info.matched ? "#16a34a" : "#dc2626",
            ),
            borderWidth: 1,
            borderRadius: 5,
            borderSkipped: false,
          },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "#fff",
            titleColor: "#1e293b",
            bodyColor: "#475569",
            borderColor: "#e2e8f0",
            borderWidth: 1,
            callbacks: {
              title: (items) =>
                partsMatrix.parts[items[0]?.dataIndex]?.[0] ?? "",
              label: (ctx) => `  Count: ${ctx.parsed.x}`,
            },
          },
        },
        scales: {
          y: {
            grid: { display: false },
            ticks: { font: { size: 10, weight: "500" }, color: "#374151" },
          },
          x: {
            beginAtZero: true,
            grid: { color: "rgba(0,0,0,0.05)" },
            ticks: { font: { size: 10 }, color: "#94a3b8" },
            title: {
              display: true,
              text: "Production Count",
              font: { size: 10 },
              color: "#94a3b8",
            },
          },
        },
      },
    };
  }, [partsMatrix]);

  const chartData = useMemo(() => {
    if (!hourlyData.length) return null;
    const maxVal = Math.max(...hourlyData.map((d) => d.qty), 1);
    return {
      data: {
        labels: hourlyData.map((d) => d.label),
        datasets: [
          {
            label: "Qty Produced",
            data: hourlyData.map((d) => d.qty),
            backgroundColor: "rgba(59,130,246,0.18)",
            borderColor: "rgba(37,99,235,1)",
            borderWidth: 2,
            borderRadius: 6,
            borderSkipped: false,
          },
          {
            label: "Downtime Events",
            data: hourlyData.map((d) => d.downtimeCount),
            backgroundColor: "rgba(251,191,36,0.25)",
            borderColor: "rgba(245,158,11,1)",
            borderWidth: 2,
            borderRadius: 6,
            borderSkipped: false,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            display: true,
            position: "top",
            labels: { boxWidth: 10, font: { size: 10 } },
          },
          tooltip: {
            backgroundColor: "#fff",
            titleColor: "#475569",
            bodyColor: "#1e293b",
            borderColor: "#e2e8f0",
            borderWidth: 1,
          },
        },
        scales: {
          x: {
            grid: { color: "rgba(148,163,184,0.15)" },
            ticks: { font: { size: 10 }, color: "#94a3b8" },
          },
          y: {
            beginAtZero: true,
            max: maxVal + Math.ceil(maxVal * 0.2) + 2,
            grid: { color: "rgba(148,163,184,0.15)" },
            ticks: { font: { size: 10 }, color: "#94a3b8" },
          },
        },
      },
    };
  }, [hourlyData]);

  // Builds the full ordered set of export blocks (tables + chart images) so
  // Excel/PDF exports mirror every section visible on screen, not just the
  // Hourly Summary table.
  const buildExportBlocks = () => {
    const modelRows = hourlyData.flatMap((row) =>
      [...row.models.entries()]
        .sort((a, b) => b[1].qty - a[1].qty)
        .map(([name, info]) => ({
          time: row.label,
          modelName: name,
          count: info.qty,
        })),
    );

    const partRows = partsMatrix.parts.map(([name, info]) => {
      const qLog = qualityByPartName[name];
      return {
        name,
        total: info.total,
        accepted: Math.max(0, info.total - (qLog?.rejected ?? 0)),
        rejected: qLog?.rejected ?? 0,
      };
    });

    const blocks = [
      {
        type: "table",
        heading: "Hourly Summary",
        columns: EXPORT_COLUMNS,
        rows: hourlyData,
      },
    ];
    const trendImg = trendChartRef.current?.toBase64Image?.();
    if (trendImg)
      blocks.push({
        type: "image",
        heading: "Hourly Trend",
        dataUrl: trendImg,
        width: 480,
        height: 230,
      });
    if (modelRows.length)
      blocks.push({
        type: "table",
        heading: "Model-wise Hourly Breakdown",
        columns: MODEL_BREAKDOWN_COLUMNS,
        rows: modelRows,
      });
    if (partRows.length)
      blocks.push({
        type: "table",
        heading: "Part Total Count",
        columns: PART_TOTAL_COLUMNS,
        rows: partRows,
      });
    const partImg = partCountChartRef.current?.toBase64Image?.();
    if (partImg)
      blocks.push({
        type: "image",
        heading: "Part Count Chart",
        dataUrl: partImg,
        width: 480,
        height: Math.max(200, partsMatrix.parts.length * 28),
      });
    return blocks;
  };

  return (
    <div className="h-full flex flex-col bg-slate-100 overflow-hidden">
      {/* HEADER */}
      <div className="sticky top-0 z-20 bg-white border-b border-slate-200 px-5 py-3 flex items-center justify-between shadow-sm shrink-0">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate("/part-process/dashboard")}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back
          </button>
          <div>
            <h1 className="text-lg font-bold text-slate-800 leading-tight">
              Part Process - Hourly Report
            </h1>
            <p className="text-[11px] text-slate-400">
              Hour-by-hour part production &amp; downtime breakdown
            </p>
          </div>
        </div>
        {totalQty > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex flex-col items-center px-4 py-1.5 rounded-lg bg-blue-50 border border-blue-100 min-w-[90px]">
              <span className="text-xl font-bold font-mono text-blue-700">
                {totalQty.toLocaleString()}
              </span>
              <span className="text-[10px] text-blue-500 font-semibold uppercase tracking-wide">
                Total Qty
              </span>
            </div>
            <button
              onClick={() =>
                exportSectionsToExcel({
                  title: "Part Process — Hourly Report",
                  subtitle: `${startTime} to ${endTime}  |  Generated ${new Date().toLocaleString()}`,
                  blocks: buildExportBlocks(),
                  filename: "hourly_report.xlsx",
                })
              }
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-emerald-600 transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
            </button>
            <button
              onClick={() =>
                exportMultiSectionPDF({
                  title: "Part Process - Hourly Report",
                  subtitle: `${startTime} to ${endTime}  |  Generated ${new Date().toLocaleString()}`,
                  blocks: buildExportBlocks(),
                  filename: "hourly_report.pdf",
                })
              }
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-rose-600 transition-colors"
            >
              <FileText className="w-3.5 h-3.5" /> PDF
            </button>
          </div>
        )}
      </div>

      {/* BODY */}
      <div className="flex-1 overflow-auto p-4 flex flex-col gap-3">
        {/* Filters */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 shrink-0">
          <div className="flex items-center gap-1.5 mb-3">
            <Filter className="w-3 h-3 text-slate-400" />
            <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest">
              Filters
            </span>
          </div>
          <div className="flex flex-wrap gap-3 items-end">
            <div className="min-w-[170px] flex-1">
              <DateTimePicker
                label="Start Time"
                name="start"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
              />
            </div>
            <div className="min-w-[170px] flex-1">
              <DateTimePicker
                label="End Time"
                name="end"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
              />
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
                  <Calendar className="w-3.5 h-3.5" />
                )}{" "}
                Yesterday
              </button>
              <button
                onClick={handleToday}
                disabled={isAnyLoading}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all ${isAnyLoading ? "bg-slate-200 text-slate-400 cursor-not-allowed" : "bg-emerald-600 hover:bg-emerald-700 text-white"}`}
              >
                {todayLoading ? <Spinner /> : <Clock className="w-3.5 h-3.5" />}{" "}
                Today
              </button>
              <button
                onClick={handleQuery}
                disabled={isAnyLoading}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all ${isAnyLoading ? "bg-slate-200 text-slate-400 cursor-not-allowed" : "bg-blue-600 hover:bg-blue-700 text-white shadow-sm shadow-blue-200"}`}
              >
                {loading ? <Spinner /> : <Search className="w-3.5 h-3.5" />}{" "}
                {loading ? "Loading..." : "Query"}
              </button>
            </div>
          </div>
        </div>

        {isAnyLoading && (
          <div className="flex-1 bg-white rounded-xl border border-slate-200 shadow-sm flex items-center justify-center gap-3">
            <Spinner cls="w-5 h-5 text-blue-600" />
            <p className="text-sm text-slate-400">Fetching dataâ€¦</p>
          </div>
        )}

        {!isAnyLoading && (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
            {/* Hourly Table */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
              <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-100 shrink-0">
                <List className="w-3.5 h-3.5 text-blue-500" />
                <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest">
                  Hourly Summary
                </span>
              </div>
              {/* Fixed height ≈ 1 shift (8 rows × 42px + header 40px) — rest scrolls */}
              <div className="overflow-auto" style={{ maxHeight: "420px" }}>
                <table className="min-w-full text-xs border-separate border-spacing-0">
                  <thead className="sticky top-0 z-10">
                    <tr className="bg-slate-50">
                      {[
                        "Shift",
                        "Hour",
                        "Target",
                        "Components Produced",
                        "Achieved %",
                        "No. of Downtime",
                        "Downtime (m:s)",
                        "Unique Components",
                      ].map((h) => (
                        <th
                          key={h}
                          className="px-3 py-2.5 text-center font-semibold text-slate-600 border-b border-slate-200 whitespace-nowrap text-[11px]"
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {hourlyData.length > 0 ? (
                      (() => {
                        // Pre-compute per-shift component totals for subtotal rows
                        const shiftComponentTotals = {};
                        hourlyData.forEach((r) => {
                          shiftComponentTotals[r.shift] =
                            (shiftComponentTotals[r.shift] || 0) +
                            r.componentQty;
                        });

                        const rows = [];
                        hourlyData.forEach((row, idx) => {
                          const isFirstInShift =
                            idx === 0 ||
                            hourlyData[idx - 1].shift !== row.shift;
                          const isLastInShift =
                            idx === hourlyData.length - 1 ||
                            hourlyData[idx + 1].shift !== row.shift;
                          const shiftBg =
                            row.shift === "Shift 1"
                              ? "bg-blue-50/20"
                              : row.shift === "Shift 2"
                                ? "bg-violet-50/20"
                                : row.shift === "Shift 3"
                                  ? "bg-amber-50/20"
                                  : "";

                          rows.push(
                            <tr
                              key={row.key}
                              className={`hover:bg-blue-50/50 transition-colors text-center ${shiftBg}`}
                            >
                              {/* Shift badge — first row of group only */}
                              <td className="px-3 py-2 border-b border-slate-100 text-center">
                                {isFirstInShift && (
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap ${
                                      row.shift === "Shift 1"
                                        ? "bg-blue-50 text-blue-700 border-blue-200"
                                        : row.shift === "Shift 2"
                                          ? "bg-violet-50 text-violet-700 border-violet-200"
                                          : row.shift === "Shift 3"
                                            ? "bg-amber-50 text-amber-700 border-amber-200"
                                            : "bg-slate-100 text-slate-600 border-slate-200"
                                    }`}
                                  >
                                    {row.shift}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 border-b border-slate-100 font-mono font-semibold text-slate-700">
                                {row.label}
                              </td>
                              <td className="px-3 py-2 border-b border-slate-100 font-semibold text-slate-600 font-mono">
                                {row.target ?? <span className="text-slate-400">—</span>}
                              </td>
                              <td className="px-3 py-2 border-b border-slate-100 font-bold text-violet-600 font-mono">
                                {row.componentQty}
                              </td>
                              <td
                                className={`px-3 py-2 border-b border-slate-100 font-bold font-mono ${
                                  row.achievedPct == null
                                    ? "text-slate-400"
                                    : row.achievedPct >= 100
                                      ? "text-emerald-600"
                                      : row.achievedPct >= 85
                                        ? "text-amber-600"
                                        : "text-rose-600"
                                }`}
                              >
                                {row.achievedPct == null ? "—" : `${row.achievedPct}%`}
                              </td>
                              <td className="px-3 py-2 border-b border-slate-100 font-bold text-amber-600">
                                {row.downtimeCount}
                              </td>
                              <td className="px-3 py-2 border-b border-slate-100 font-mono text-rose-500">
                                {secsToMMSS(row.downtimeSecs)}
                              </td>
                              <td className="px-3 py-2 border-b border-slate-100 text-center font-bold text-violet-600 font-mono">
                                {row.models.size}
                              </td>
                            </tr>,
                          );

                          // Shift subtotal separator row
                          if (isLastInShift) {
                            rows.push(
                              <tr
                                key={`sub_${row.shift}`}
                                className={`text-center font-bold text-[11px] ${
                                  row.shift === "Shift 1"
                                    ? "bg-blue-100/60"
                                    : row.shift === "Shift 2"
                                      ? "bg-violet-100/60"
                                      : row.shift === "Shift 3"
                                        ? "bg-amber-100/60"
                                        : "bg-slate-100"
                                }`}
                              >
                                <td
                                  colSpan={2}
                                  className="px-3 py-1.5 border-b-2 border-slate-300 text-left text-slate-600 italic text-[10px]"
                                >
                                  {row.shift} — Subtotal
                                </td>
                                <td className="px-3 py-1.5 border-b-2 border-slate-300 text-slate-700">
                                  {sumTarget(hourlyData.filter((r) => r.shift === row.shift)) ?? "—"}
                                </td>
                                <td className="px-3 py-1.5 border-b-2 border-slate-300 text-violet-700">
                                  {shiftComponentTotals[row.shift]}
                                </td>
                                <td className="px-3 py-1.5 border-b-2 border-slate-300 text-slate-700">
                                  {pctOf(shiftComponentTotals[row.shift], sumTarget(hourlyData.filter((r) => r.shift === row.shift)))}
                                </td>
                                <td className="px-3 py-1.5 border-b-2 border-slate-300 text-amber-700">
                                  {hourlyData
                                    .filter((r) => r.shift === row.shift)
                                    .reduce((s, r) => s + r.downtimeCount, 0)}
                                </td>
                                <td className="px-3 py-1.5 border-b-2 border-slate-300 text-rose-600 font-mono">
                                  {secsToMMSS(
                                    hourlyData
                                      .filter((r) => r.shift === row.shift)
                                      .reduce((s, r) => s + r.downtimeSecs, 0),
                                  )}
                                </td>
                                <td className="px-3 py-1.5 border-b-2 border-slate-300" />
                              </tr>,
                            );
                          }
                        });
                        return rows;
                      })()
                    ) : (
                      <tr>
                        <td colSpan={8} className="py-10 text-center">
                          <div className="flex flex-col items-center gap-2 text-slate-300">
                            <PackageOpen
                              className="w-8 h-8 opacity-50"
                              strokeWidth={1.2}
                            />
                            <p className="text-xs text-slate-400">
                              No data. Run a query.
                            </p>
                          </div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {hourlyData.length > 0 && (
                    <tfoot className="sticky bottom-0 z-10">
                      <tr className="bg-slate-200 font-bold text-center text-[11px]">
                        <td className="px-3 py-2 border-t-2 border-slate-400" />
                        <td className="px-3 py-2 border-t-2 border-slate-400 text-slate-700">
                          Grand Total
                        </td>
                        <td className="px-3 py-2 border-t-2 border-slate-400 text-slate-700 font-mono">
                          {sumTarget(hourlyData)?.toLocaleString() ?? "—"}
                        </td>
                        <td className="px-3 py-2 border-t-2 border-slate-400 text-violet-700 font-mono">
                          {hourlyData.reduce((s, r) => s + r.componentQty, 0).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 border-t-2 border-slate-400 text-slate-700 font-mono">
                          {pctOf(hourlyData.reduce((s, r) => s + r.componentQty, 0), sumTarget(hourlyData))}
                        </td>
                        <td className="px-3 py-2 border-t-2 border-slate-400 text-amber-700">
                          {hourlyData.reduce((s, r) => s + r.downtimeCount, 0)}
                        </td>
                        <td className="px-3 py-2 border-t-2 border-slate-400 text-rose-600 font-mono">
                          {secsToMMSS(
                            hourlyData.reduce((s, r) => s + r.downtimeSecs, 0),
                          )}
                        </td>
                        <td className="px-3 py-2 border-t-2 border-slate-400" />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>

            {/* Chart */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
              <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-100 shrink-0">
                <BarChart2 className="w-3.5 h-3.5 text-blue-500" />
                <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest">
                  Hourly Trend
                </span>
              </div>
              <div className="p-4 h-[40vh] min-h-[280px]">
                {chartData ? (
                  <Bar
                    ref={trendChartRef}
                    data={chartData.data}
                    options={chartData.options}
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center h-full gap-2 text-slate-300">
                    <BarChart2
                      className="w-8 h-8 opacity-50"
                      strokeWidth={1.2}
                    />
                    <p className="text-xs text-slate-400">
                      No chart data. Run a query.
                    </p>
                  </div>
                )}
              </div>
            </div>
            {partsMatrix.parts.length > 0 && (
              <>
                <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
                  {/* ── MODEL-WISE HOURLY BREAKDOWN — with scroll ── */}
                  <div className="xl:col-span-2 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
                    <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-100 shrink-0">
                      <List className="w-3.5 h-3.5 text-blue-500" />
                      <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest">
                        Model-wise Hourly Breakdown
                      </span>
                      <span className="text-[10px] text-slate-300 ml-1">
                        · Units per model variant
                      </span>
                      <span className="ml-auto text-[10px] text-slate-400">
                        {partsMatrix.parts.length} model
                        {partsMatrix.parts.length !== 1 ? "s" : ""}
                      </span>
                    </div>
                    {/* Fixed height — same as hourly table (~1 shift) */}
                    <div
                      className="overflow-auto"
                      style={{ maxHeight: "420px" }}
                    >
                      <table className="min-w-full text-xs border-separate border-spacing-0">
                        <thead className="sticky top-0 z-10 bg-slate-50">
                          <tr>
                            <th className="px-5 py-2.5 text-center text-[11px] font-semibold text-slate-500 border-b border-slate-200 w-24">
                              Time
                            </th>
                            <th className="px-5 py-2.5 text-center text-[11px] font-semibold text-slate-500 border-b border-slate-200">
                              Model Name
                            </th>
                            <th className="px-5 py-2.5 text-center text-[11px] font-semibold text-slate-500 border-b border-slate-200 w-24">
                              Count
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {hourlyData.flatMap((row) =>
                            [...row.models.entries()]
                              .sort((a, b) => b[1].qty - a[1].qty)
                              .map(([name, info], idx) => (
                                <tr
                                  key={`${row.key}-${name}`}
                                  className="hover:bg-slate-50 transition-colors"
                                >
                                  <td className="px-5 py-2.5 text-center border-b border-slate-100">
                                    {idx === 0 ? (
                                      <span className="text-[13px] font-semibold text-slate-500">
                                        {row.label}
                                      </span>
                                    ) : null}
                                  </td>
                                  <td className="px-5 py-2.5 text-center border-b border-slate-100">
                                    {info.matched ? (
                                      <span className="text-[12px] font-medium text-slate-700">
                                        {name}
                                      </span>
                                    ) : (
                                      <span className="text-[12px] font-mono text-slate-500">
                                        {name}
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-5 py-2.5 text-center border-b border-slate-100">
                                    <span className="text-[14px] font-bold text-blue-600">
                                      {info.qty}
                                    </span>
                                  </td>
                                </tr>
                              )),
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* ── PART NAME TOTAL COUNT ── */}
                  <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
                    <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-100 shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                      <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest">
                        Part Total Count
                      </span>
                      <span className="ml-auto text-[10px] font-bold text-blue-600">
                        {partsMatrix.parts.reduce((s, [, i]) => s + i.total, 0)}{" "}
                        total
                      </span>
                    </div>
                    {/* Fixed height — matches breakdown section */}
                    <div
                      className="overflow-auto"
                      style={{ maxHeight: "420px" }}
                    >
                      <table className="min-w-full text-xs border-separate border-spacing-0">
                        <thead className="sticky top-0 z-10 bg-slate-50">
                          <tr>
                            <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 border-b border-slate-200">
                              Part Name
                            </th>
                            <th className="px-4 py-2.5 text-center text-[11px] font-semibold text-slate-500 border-b border-slate-200 w-20">
                              Total
                            </th>
                            <th className="px-4 py-2.5 text-center text-[11px] font-semibold text-emerald-600 border-b border-slate-200 w-20">
                              Accepted
                            </th>
                            <th className="px-4 py-2.5 text-center text-[11px] font-semibold text-rose-500 border-b border-slate-200 w-20">
                              Rejected
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {partsMatrix.parts.map(([name, info], idx) => {
                            const qLog = qualityByPartName[name];
                            return (
                              <tr
                                key={name}
                                className={`transition-colors ${info.matched ? "hover:bg-emerald-50/30" : "hover:bg-rose-50/20"} ${idx % 2 === 0 ? "" : "bg-slate-50/40"}`}
                              >
                                <td className="px-4 py-2.5 border-b border-slate-100">
                                  {info.matched ? (
                                    <span className="text-[12px] font-semibold text-emerald-700 leading-snug block">
                                      {name}
                                    </span>
                                  ) : (
                                    <div>
                                      <span className="text-[11px] font-mono text-slate-600 leading-snug block">
                                        {name}
                                      </span>
                                      <span className="text-[9px] font-bold text-rose-500">
                                        ⚠ Master not exist
                                      </span>
                                    </div>
                                  )}
                                </td>
                                <td className="px-4 py-2.5 border-b border-slate-100 text-center">
                                  <span className="text-[14px] font-bold font-mono text-blue-600">
                                    {info.total}
                                  </span>
                                </td>
                                <td className="px-4 py-2.5 border-b border-slate-100 text-center font-bold font-mono text-emerald-600">
                                  {Math.max(
                                    0,
                                    info.total - (qLog?.rejected ?? 0),
                                  )}
                                </td>
                                <td className="px-4 py-2.5 border-b border-slate-100 text-center font-bold font-mono text-rose-500">
                                  {qLog?.rejected ?? 0}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        {/* Footer total */}
                        <tfoot className="sticky bottom-0">
                          {(() => {
                            const qTotAcc = partsMatrix.parts.reduce(
                              (s, [name, info]) =>
                                s +
                                Math.max(
                                  0,
                                  info.total -
                                    (qualityByPartName[name]?.rejected ?? 0),
                                ),
                              0,
                            );
                            const qTotRej = partsMatrix.parts.reduce(
                              (s, [name]) =>
                                s + (qualityByPartName[name]?.rejected ?? 0),
                              0,
                            );
                            return (
                              <tr className="bg-slate-100 font-bold">
                                <td className="px-4 py-2 border-t-2 border-slate-300 text-[11px] text-slate-600">
                                  Total
                                </td>
                                <td className="px-4 py-2 border-t-2 border-slate-300 text-center">
                                  <span className="text-[13px] font-bold font-mono text-blue-700">
                                    {partsMatrix.parts.reduce(
                                      (s, [, i]) => s + i.total,
                                      0,
                                    )}
                                  </span>
                                </td>
                                <td className="px-4 py-2 border-t-2 border-slate-300 text-center font-mono text-emerald-700">
                                  {qTotAcc}
                                </td>
                                <td className="px-4 py-2 border-t-2 border-slate-300 text-center font-mono text-rose-500">
                                  {qTotRej}
                                </td>
                              </tr>
                            );
                          })()}
                        </tfoot>
                      </table>
                    </div>
                  </div>
                </div>

                {/* ── PART COUNT CHART — full width below the two columns ── */}
                {partCountChart && (
                  <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                    <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-100 shrink-0">
                      <BarChart2 className="w-3.5 h-3.5 text-blue-500" />
                      <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest">
                        Part Count Chart
                      </span>
                      <div className="ml-auto flex items-center gap-4 text-[10px] text-slate-500">
                        <span className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-sm inline-block bg-emerald-500" />{" "}
                          Master matched
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-sm inline-block bg-rose-400" />{" "}
                          Not in master
                        </span>
                      </div>
                    </div>
                    {/* Height scales with number of parts (44px per bar, min 200px) */}
                    <div
                      className="p-4"
                      style={{
                        height: Math.max(200, partsMatrix.parts.length * 44),
                      }}
                    >
                      <Bar
                        ref={partCountChartRef}
                        data={partCountChart.data}
                        options={partCountChart.options}
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default PartProcessHourlyReport;
