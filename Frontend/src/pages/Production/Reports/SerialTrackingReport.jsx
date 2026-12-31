import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import {
  Search,
  Loader2,
  PackageOpen,
  ChevronLeft,
  ChevronRight,
  X,
} from "lucide-react";
import DateTimePicker from "../../../components/ui/DateTimePicker.jsx";
import ExportButton from "../../../components/ui/ExportButton.jsx";
import { baseURL } from "../../../assets/assets.js";
import { productionDayStart, productionMonthStart } from "../../../utils/dateUtils";

// One row per FG unit whose production STARTED (first stage scan) in the
// selected range — Foaming / Assembly / FG serials, current stage, FG
// unloading and dispatch. Status follows the Consolidated Report:
// DISPATCHED > HOLD > UNLOADED > REWORK > IN PROCESS > NOT STARTED.
// Layout/styling mirrors Production › Overview.

const pad = (n) => (n < 10 ? "0" + n : n);
const fmt = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const fmtDT = (v) =>
  v ? String(v).replace("T", " ").replace("Z", "").slice(0, 19) : "";

const Spinner = ({ cls = "w-4 h-4" }) => (
  <Loader2 className={`animate-spin ${cls}`} />
);

const COLUMNS = [
  ["ModelName", "Model Name"],
  ["FoamingSerial", "Foaming Serial"],
  ["AssemblySerial", "Assembly Serial"],
  ["FGSerial", "FG Serial"],
  ["AssetTag", "Asset Tag"],
  ["CustomerQR", "Customer QR"],
  ["NFC_UID", "NFC UID"],
  ["CurrentStage", "Current Stage"],
  ["StageDateTime", "Datetime", true],
  ["UnloadingDateTime", "FG Unloading Datetime", true],
  ["SessionID", "Session ID"],
  ["VehicleNo", "Vehicle No"],
  ["DispatchDateTime", "Dispatch Datetime", true],
  ["Status", "Status"],
];
const MONO = new Set([
  "FoamingSerial",
  "AssemblySerial",
  "FGSerial",
  "SessionID",
]);

const STATUS_STYLE = {
  DISPATCHED: "bg-emerald-100 text-emerald-700",
  UNLOADED: "bg-blue-100 text-blue-700",
  "IN PROCESS": "bg-slate-200 text-slate-700",
  REWORK: "bg-amber-100 text-amber-700",
  HOLD: "bg-red-100 text-red-700",
  "NOT STARTED": "bg-slate-100 text-slate-500",
};
const STATUS_ORDER = Object.keys(STATUS_STYLE);
const PAGE_SIZE = 200;

const stageLabel = (r) =>
  r.Status === "REWORK"
    ? `${r.ReworkStation || r.CurrentStage} (Rework)`
    : r.CurrentStage;
const cellValue = (r, k, isDate) =>
  isDate ? fmtDT(r[k]) : k === "CurrentStage" ? stageLabel(r) : (r[k] ?? "");

const quickBtn = (busy, color) =>
  `flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
    busy
      ? "bg-slate-200 text-slate-400 cursor-not-allowed"
      : `${color} text-white shadow-sm`
  }`;

const SerialTrackingReport = () => {
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [data, setData] = useState([]);
  const [loadingKey, setLoadingKey] = useState(null); // query | yday | today | mtd
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(null);
  const [page, setPage] = useState(1);
  const loading = loadingKey !== null;

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchTerm), 300);
    return () => clearTimeout(t);
  }, [searchTerm]);

  useEffect(() => setPage(1), [debouncedSearch, statusFilter, data]);

  const fetchData = async (s, e, key) => {
    if (!s || !e) return toast.error("Please select Start and End time.");
    setLoadingKey(key);
    setData([]);
    setStatusFilter(null);
    try {
      const res = await axios.get(`${baseURL}prod/serial-tracking`, {
        params: { startDate: s, endDate: e },
      });
      if (res?.data?.success) setData(res.data.data);
    } catch (err) {
      toast.error(
        err?.response?.data?.message ||
          "Failed to fetch Serial Tracking Report.",
      );
    } finally {
      setLoadingKey(null);
    }
  };

  const runRange = (s, e, key) => {
    setStartTime(fmt(s));
    setEndTime(fmt(e));
    fetchData(fmt(s), fmt(e), key);
  };
  const today8 = () => {
    const t = new Date();
    t.setTime(productionDayStart().getTime());
    return t;
  };
  const handleYesterday = () => {
    const t8 = today8();
    const y8 = new Date(t8);
    y8.setDate(t8.getDate() - 1);
    runRange(y8, t8, "yday");
  };
  const handleToday = () => runRange(today8(), new Date(), "today");
  const handleMTD = () => {
    const now = new Date();
    runRange(
      productionMonthStart(),
      now,
      "mtd",
    );
  };

  const filteredData = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return data.filter(
      (r) =>
        (!statusFilter || r.Status === statusFilter) &&
        (!q ||
          COLUMNS.some(([k]) =>
            String(r[k] ?? "")
              .toLowerCase()
              .includes(q),
          )),
    );
  }, [data, debouncedSearch, statusFilter]);

  // Status summary over all loaded rows (so the row filter stays usable)
  const statusSummary = useMemo(() => {
    const m = {};
    data.forEach((r) => (m[r.Status] = (m[r.Status] || 0) + 1));
    return STATUS_ORDER.filter((s) => m[s]).map((s) => [s, m[s]]);
  }, [data]);

  // Where the not-yet-finished units are sitting (follows current filters)
  const stageSummary = useMemo(() => {
    const m = new Map();
    filteredData
      .filter((r) => r.Status === "IN PROCESS" || r.Status === "REWORK")
      .forEach((r) => {
        const k = stageLabel(r);
        m.set(k, (m.get(k) || 0) + 1);
      });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [filteredData]);

  const dispatched = statusSummary.find(([s]) => s === "DISPATCHED")?.[1] ?? 0;
  const pageCount = Math.max(1, Math.ceil(filteredData.length / PAGE_SIZE));
  const pageRows = filteredData.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const exportRows = async () =>
    filteredData.map((r) =>
      Object.fromEntries(
        COLUMNS.map(([k, label, isDate]) => [label, cellValue(r, k, isDate)]),
      ),
    );

  const th =
    "sticky top-0 z-20 bg-slate-100 px-3 py-2.5 font-semibold text-slate-600 border-b border-slate-200 whitespace-nowrap";
  const thSide =
    "sticky top-0 z-20 bg-slate-100 px-3 py-2.5 font-semibold text-slate-500 border-b border-slate-200";

  return (
    <div className="h-full flex flex-col bg-slate-100 overflow-hidden">
      {/* ── Page Header ── */}
      <div className="sticky top-0 z-20 bg-white border-b border-slate-200 px-5 py-3 flex items-center justify-between shadow-sm shrink-0">
        <div>
          <h1 className="text-lg font-bold text-slate-800 tracking-tight leading-tight">
            Serial Tracking Report
          </h1>
          <p className="text-[11px] text-slate-400">
            Foaming, assembly and FG serials of every unit started in the range,
            with current stage, unloading and dispatch
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex flex-col items-center px-4 py-1.5 rounded-lg bg-blue-50 border border-blue-100 min-w-22.5">
            <span className="text-xl font-bold font-mono text-blue-700">
              {data.length}
            </span>
            <span className="text-[10px] text-blue-500 font-medium uppercase tracking-wide">
              Total Units
            </span>
          </div>
          {data.length > 0 && (
            <div className="flex flex-col items-center px-4 py-1.5 rounded-lg bg-emerald-50 border border-emerald-100 min-w-22.5">
              <span className="text-xl font-bold font-mono text-emerald-700">
                {dispatched}
              </span>
              <span className="text-[10px] text-emerald-500 font-medium uppercase tracking-wide">
                Dispatched
              </span>
            </div>
          )}
        </div>
      </div>

      {/* ── Body ── */}
      <div className="flex-1 overflow-hidden flex flex-col p-4 gap-3">
        {/* ── Filters ── */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 shrink-0">
          <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-widest mb-3">
            Filters
          </p>

          <div className="flex flex-wrap gap-3 items-end">
            <div className="min-w-46.25 flex-1">
              <DateTimePicker
                label="Start Time"
                name="startTime"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
              />
            </div>
            <div className="min-w-46.25 flex-1">
              <DateTimePicker
                label="End Time"
                name="endTime"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
              />
            </div>

            <div className="flex items-center gap-2 pb-0.5 flex-wrap">
              <button
                onClick={() => fetchData(startTime, endTime, "query")}
                disabled={loading}
                className={`flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
                  loading
                    ? "bg-slate-200 text-slate-400 cursor-not-allowed"
                    : "bg-blue-600 hover:bg-blue-700 text-white shadow-sm shadow-blue-200"
                }`}
              >
                {loadingKey === "query" ? (
                  <Spinner cls="w-4 h-4" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
                {loadingKey === "query" ? "Fetching…" : "Query"}
              </button>
              <button
                onClick={handleYesterday}
                disabled={loading}
                className={quickBtn(loading, "bg-amber-500 hover:bg-amber-600")}
              >
                {loadingKey === "yday" && <Spinner cls="w-4 h-4" />}
                {loadingKey === "yday" ? "Loading…" : "Yesterday"}
              </button>
              <button
                onClick={handleToday}
                disabled={loading}
                className={quickBtn(
                  loading,
                  "bg-emerald-600 hover:bg-emerald-700",
                )}
              >
                {loadingKey === "today" && <Spinner cls="w-4 h-4" />}
                {loadingKey === "today" ? "Loading…" : "Today"}
              </button>
              <button
                onClick={handleMTD}
                disabled={loading}
                className={quickBtn(
                  loading,
                  "bg-indigo-600 hover:bg-indigo-700",
                )}
              >
                {loadingKey === "mtd" && <Spinner cls="w-4 h-4" />}
                {loadingKey === "mtd" ? "Loading…" : "MTD"}
              </button>
            </div>
          </div>
        </div>

        {/* ── Report Container ── */}
        <div className="flex-1 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col min-h-0">
          <div className="flex items-center justify-between px-4 py-2.5 border-b bg-slate-100 border-slate-200 shrink-0">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Serial Tracking
            </span>
            <span className="text-[11px] text-slate-400">
              {filteredData.length !== data.length
                ? `${filteredData.length} of ${data.length} records`
                : `${data.length} records`}
            </span>
          </div>

          {/* ── Two Panel Body ── */}
          <div className="flex-1 flex min-h-0 overflow-hidden">
            {/* LEFT PANEL — UNIT DETAILS */}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
              <div className="flex items-center justify-between gap-3 px-4 py-2 border-b bg-slate-100 border-slate-200 shrink-0">
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Unit Details
                </span>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Search serial, model, stage, vehicle…"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="w-64 pl-8 pr-7 py-1 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-400"
                    />
                    {searchTerm && (
                      <button
                        onClick={() => setSearchTerm("")}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  {data.length > 0 && (
                    <ExportButton
                      fetchData={exportRows}
                      filename="Serial_Tracking_Report"
                    />
                  )}
                </div>
              </div>

              <div className="flex-1 min-h-0 min-w-0 overflow-auto">
                {loading ? (
                  <div className="flex items-center justify-center h-full gap-2 text-blue-600">
                    <Spinner cls="w-5 h-5" />
                    <span className="text-sm">Loading…</span>
                  </div>
                ) : (
                  <table className="min-w-300 w-full text-xs text-left border-separate border-spacing-0">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className={th}>Sr. No.</th>
                        {COLUMNS.map(([k, label]) => (
                          <th key={k} className={th}>
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {pageRows.length > 0 ? (
                        pageRows.map((r, i) => (
                          <tr
                            key={`${r.FoamingSerial}-${r.FGSerial}-${i}`}
                            className="hover:bg-blue-50/60 transition-colors even:bg-slate-50/40"
                          >
                            <td className="px-3 py-2 border-b border-slate-100 font-mono text-slate-400 whitespace-nowrap">
                              {(page - 1) * PAGE_SIZE + i + 1}
                            </td>
                            {COLUMNS.map(([k, , isDate]) => (
                              <td
                                key={k}
                                className={`px-3 py-2 border-b border-slate-100 whitespace-nowrap ${
                                  k === "ModelName"
                                    ? "font-medium text-slate-800"
                                    : isDate
                                      ? "font-mono text-[10px] text-slate-500"
                                      : MONO.has(k)
                                        ? "font-mono text-slate-700"
                                        : "text-slate-600"
                                }`}
                              >
                                {k === "Status" ? (
                                  <span
                                    className={`inline-block font-bold px-2 py-0.5 rounded-md text-[10px] ${STATUS_STYLE[r.Status] || ""}`}
                                  >
                                    {r.Status}
                                  </span>
                                ) : (
                                  cellValue(r, k, isDate)
                                )}
                              </td>
                            ))}
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td
                            colSpan={COLUMNS.length + 1}
                            className="py-16 text-center"
                          >
                            <div className="flex flex-col items-center gap-3 text-slate-400">
                              <PackageOpen
                                className="w-12 h-12 opacity-20"
                                strokeWidth={1.2}
                              />
                              <p className="text-sm">
                                {data.length > 0
                                  ? "No records match the current filter."
                                  : "No data found. Apply filters and click Query."}
                              </p>
                            </div>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                )}
              </div>

              {filteredData.length > PAGE_SIZE && (
                <div className="flex items-center justify-between px-4 py-2 border-t border-slate-200 text-[11px] text-slate-500 shrink-0">
                  <span>
                    {(page - 1) * PAGE_SIZE + 1}–
                    {Math.min(page * PAGE_SIZE, filteredData.length)} of{" "}
                    {filteredData.length}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={page === 1}
                      className="p-1 rounded-md border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span>
                      Page {page} / {pageCount}
                    </span>
                    <button
                      onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                      disabled={page === pageCount}
                      className="p-1 rounded-md border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* RIGHT PANEL — SUMMARY */}
            <div className="w-105 shrink-0 border-l border-slate-200 flex flex-col min-h-0 bg-slate-50/50">
              <div className="flex items-center justify-between px-3 py-2.5 border-b bg-slate-100 border-slate-200 shrink-0">
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Status-wise Summary
                </span>
              </div>

              <div className="flex-1 min-h-0 overflow-auto">
                {loading ? (
                  <div className="flex items-center justify-center h-20 gap-2 text-slate-400 text-xs">
                    <Spinner cls="w-4 h-4" />
                    Loading…
                  </div>
                ) : statusSummary.length === 0 ? (
                  <p className="text-center text-slate-400 text-xs py-10">
                    No summary yet.
                  </p>
                ) : (
                  <>
                    <table className="w-full text-xs text-left border-separate border-spacing-0">
                      <thead>
                        <tr>
                          <th className={`${thSide} text-left`}>Status</th>
                          <th className={`${thSide} text-right`}>Qty</th>
                        </tr>
                      </thead>
                      <tbody>
                        {statusSummary.map(([s, n]) => (
                          <tr
                            key={s}
                            onClick={() =>
                              setStatusFilter((prev) => (prev === s ? null : s))
                            }
                            className={`cursor-pointer transition-colors ${
                              statusFilter === s
                                ? "bg-blue-100"
                                : "hover:bg-white even:bg-white/60"
                            }`}
                          >
                            <td className="px-3 py-2 border-b border-slate-100 font-medium text-slate-700">
                              {s}
                            </td>
                            <td className="px-3 py-2 border-b border-slate-100 text-right">
                              <span
                                className={`inline-block font-bold px-2 py-0.5 rounded-md text-[11px] ${
                                  statusFilter === s
                                    ? "bg-blue-200 text-blue-800"
                                    : "bg-slate-200 text-slate-700"
                                }`}
                              >
                                {n}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    {stageSummary.length > 0 && (
                      <table className="w-full text-xs text-left border-separate border-spacing-0 mt-3">
                        <thead>
                          <tr>
                            <th className={`${thSide} text-left`}>
                              In-Process Stage
                            </th>
                            <th className={`${thSide} text-right`}>Qty</th>
                          </tr>
                        </thead>
                        <tbody>
                          {stageSummary.map(([stage, n]) => (
                            <tr
                              key={stage}
                              onClick={() =>
                                setSearchTerm(stage.replace(/ \(Rework\)$/, ""))
                              }
                              className="cursor-pointer transition-colors hover:bg-white even:bg-white/60"
                            >
                              <td
                                className="px-3 py-2 border-b border-slate-100 font-medium text-slate-700 break-all"
                                title={stage}
                              >
                                {stage}
                              </td>
                              <td className="px-3 py-2 border-b border-slate-100 text-right">
                                <span className="inline-block font-bold px-2 py-0.5 rounded-md text-[11px] bg-slate-200 text-slate-700">
                                  {n}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </>
                )}
              </div>

              {statusSummary.length > 0 && (
                <p className="text-[10px] text-slate-400 text-center px-3 py-2 border-t border-slate-200 shrink-0">
                  Tap a status to filter · tap again to clear
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SerialTrackingReport;
