import { useState, useMemo } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import DateTimePicker from "../../../components/ui/DateTimePicker";
import ExportButton from "../../../components/ui/ExportButton";
import { baseURL } from "../../../assets/assets";
import {
  Search,
  ChevronUp,
  ChevronDown,
  Loader2,
  PackageOpen,
  X,
  AlertTriangle,
} from "lucide-react";
import { productionDayStart, productionMonthStart } from "../../../utils/dateUtils";

const Spinner = ({ cls = "w-4 h-4" }) => (
  <Loader2 className={`animate-spin ${cls}`} />
);

const SortIcon = ({ active, dir }) => (
  <span className="inline-flex flex-col ml-1">
    <ChevronUp
      className={`w-2.5 h-2.5 -mb-0.5 ${active && dir === "asc" ? "text-blue-500" : "text-slate-400"}`}
    />
    <ChevronDown
      className={`w-2.5 h-2.5 ${active && dir === "desc" ? "text-blue-500" : "text-slate-400"}`}
    />
  </span>
);

const pad = (n) => (n < 10 ? "0" + n : n);
const fmt = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const fmtDT = (v) => (v ? String(v).replace("T", " ").replace("Z", "").slice(0, 19) : "");

const COLUMNS = [
  { label: "FG Serial", key: "FG_Serial", mono: true },
  { label: "Asset Tag No", key: "Asset_Tag_No", mono: true },
  { label: "Material Name", key: "Material_Name" },
  { label: "Foaming Barcode", key: "Foaming_Barcode", mono: true },
  { label: "NFC Serial", key: "NFC_Serial", mono: true },
  { label: "MAC 1", key: "MAC_1", mono: true },
  { label: "MAC 2", key: "MAC_2", mono: true },
  { label: "Last Activity On", key: "Last_Activity_On", date: true },
];

const CHECKS = [
  { key: "DupFG", label: "Dup FG", mustBeZero: true },
  { key: "DupNFC", label: "Dup NFC", mustBeZero: true },
  { key: "DupMAC", label: "Dup MAC", mustBeZero: true },
  { key: "DupFoaming", label: "Dup Foaming", mustBeZero: true },
  { key: "DroppedDupFoaming", label: "Dropped (Dup Foaming)" },
];

const FreezerNFCReport = () => {
  const now = new Date();
  const [startTime, setStartTime] = useState(
    fmt(productionMonthStart()),
  );
  const [endTime, setEndTime] = useState(fmt(now));
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState([]);
  const [ruleCheck, setRuleCheck] = useState(null);
  const [typeFilter, setTypeFilter] = useState(null);
  const [search, setSearch] = useState("");
  const [sortConfig, setSortConfig] = useState({ key: null, direction: "asc" });

  const [quickLoading, setQuickLoading] = useState(null); // "yday" | "today" | "mtd"

  const fetchData = async (start = startTime, end = endTime) => {
    if (!start || !end) {
      toast.error("Please select Time Range.");
      return;
    }
    try {
      setLoading(true);
      setRows([]);
      setRuleCheck(null);
      setTypeFilter(null);
      const res = await axios.get(`${baseURL}prod/freezer-nfc-report`, {
        params: { startDate: start, endDate: end },
      });
      if (res?.data?.success) {
        setRows(res.data.data);
        setRuleCheck(res.data.ruleCheck);
      }
    } catch {
      toast.error("Failed to fetch Freezer NFC Report data.");
    } finally {
      setLoading(false);
    }
  };

  // Quick filters — same 8 AM shift-day windows as the other reports
  const quickFetch = async (key, start, end) => {
    setStartTime(fmt(start));
    setEndTime(fmt(end));
    setQuickLoading(key);
    await fetchData(fmt(start), fmt(end));
    setQuickLoading(null);
  };
  const today8AM = () => {
    const d = new Date();
    d.setTime(productionDayStart().getTime());
    return d;
  };
  const fetchYesterday = () => {
    const end = today8AM();
    const start = new Date(end);
    start.setDate(end.getDate() - 1);
    quickFetch("yday", start, end);
  };
  const fetchToday = () => quickFetch("today", today8AM(), new Date());
  const fetchMTD = () => {
    const n = new Date();
    quickFetch("mtd", productionMonthStart(), n);
  };

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (!typeFilter || r.NFC_Type === typeFilter) &&
        (!s ||
          [r.FG_Serial, r.Foaming_Barcode, r.NFC_Serial, r.MAC_1, r.MAC_2, r.Asset_Tag_No]
            .some((v) => v && String(v).toLowerCase().includes(s))),
    );
  }, [rows, typeFilter, search]);

  const sorted = useMemo(() => {
    if (!sortConfig.key) return filtered;
    return [...filtered].sort((a, b) => {
      const av = a[sortConfig.key] ?? "",
        bv = b[sortConfig.key] ?? "";
      if (av < bv) return sortConfig.direction === "asc" ? -1 : 1;
      if (av > bv) return sortConfig.direction === "asc" ? 1 : -1;
      return 0;
    });
  }, [filtered, sortConfig]);

  const requestSort = (key) =>
    setSortConfig((prev) => ({
      key,
      direction: prev.key === key && prev.direction === "asc" ? "desc" : "asc",
    }));

  const exportRows = () =>
    sorted.map((r) =>
      Object.fromEntries(
        COLUMNS.map((c) => [c.label, c.date ? fmtDT(r[c.key]) : (r[c.key] ?? "")]),
      ),
    );

  const typeCounts = {
    single: ruleCheck?.SingleNFC ?? 0,
    innerOuter: ruleCheck?.InnerOuterNFC ?? 0,
  };

  return (
    <div className="h-full flex flex-col bg-slate-100 overflow-hidden">
      {/* ── HEADER ── */}
      <div className="sticky top-0 z-20 bg-white border-b border-slate-200 px-5 py-3 flex items-center justify-between shadow-sm shrink-0">
        <div>
          <h1 className="text-lg font-bold text-slate-800 tracking-tight leading-tight">
            Freezer NFC Report
          </h1>
          <p className="text-[11px] text-slate-400">
            Inner + outer NFC and older single-NFC freezers, with rule checks
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setTypeFilter(null)}
            className={`flex flex-col items-center px-4 py-1.5 rounded-lg bg-blue-50 border border-blue-100 min-w-[90px] cursor-pointer ${!typeFilter && rows.length ? "ring-2 ring-blue-300" : ""}`}
          >
            <span className="text-xl font-bold font-mono text-blue-700">
              {ruleCheck?.TotalFG ?? 0}
            </span>
            <span className="text-[10px] text-blue-500 font-medium uppercase tracking-wide">
              Total FG
            </span>
          </button>
          <button
            onClick={() => setTypeFilter((p) => (p === "Inner + Outer NFC" ? null : "Inner + Outer NFC"))}
            className={`flex flex-col items-center px-4 py-1.5 rounded-lg bg-emerald-50 border border-emerald-100 min-w-[90px] cursor-pointer ${typeFilter === "Inner + Outer NFC" ? "ring-2 ring-emerald-300" : ""}`}
          >
            <span className="text-xl font-bold font-mono text-emerald-700">
              {typeCounts.innerOuter}
            </span>
            <span className="text-[10px] text-emerald-600 font-medium uppercase tracking-wide">
              Inner + Outer
            </span>
          </button>
          <button
            onClick={() => setTypeFilter((p) => (p === "Single NFC" ? null : "Single NFC"))}
            className={`flex flex-col items-center px-4 py-1.5 rounded-lg bg-violet-50 border border-violet-100 min-w-[90px] cursor-pointer ${typeFilter === "Single NFC" ? "ring-2 ring-violet-300" : ""}`}
          >
            <span className="text-xl font-bold font-mono text-violet-700">
              {typeCounts.single}
            </span>
            <span className="text-[10px] text-violet-600 font-medium uppercase tracking-wide">
              Single NFC
            </span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-hidden flex flex-col p-4 gap-3">
        {/* ── FILTERS ── */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 shrink-0">
          <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-widest mb-3">
            Filters
          </p>
          <div className="flex flex-wrap gap-3 items-end">
            <div className="min-w-[185px] flex-1">
              <DateTimePicker
                label="FG Label From"
                name="startTime"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
              />
            </div>
            <div className="min-w-[185px] flex-1">
              <DateTimePicker
                label="FG Label To"
                name="endTime"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
              />
            </div>
            <div className="flex items-center gap-2 pb-0.5">
              <button
                onClick={() => fetchData()}
                disabled={loading}
                className={`flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
                  loading
                    ? "bg-slate-200 text-slate-400 cursor-not-allowed"
                    : "bg-blue-600 hover:bg-blue-700 text-white shadow-sm shadow-blue-200"
                }`}
              >
                {loading ? <Spinner /> : <Search className="w-4 h-4" />}
                {loading && !quickLoading
                  ? "Fetching… (can take a minute)"
                  : "Query"}
              </button>
              {[
                { key: "yday", label: "Yesterday", onClick: fetchYesterday, cls: "bg-amber-500 hover:bg-amber-600" },
                { key: "today", label: "Today", onClick: fetchToday, cls: "bg-emerald-600 hover:bg-emerald-700" },
                { key: "mtd", label: "MTD", onClick: fetchMTD, cls: "bg-indigo-600 hover:bg-indigo-700" },
              ].map((b) => (
                <button
                  key={b.key}
                  onClick={b.onClick}
                  disabled={loading}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
                    loading
                      ? "bg-slate-200 text-slate-400 cursor-not-allowed"
                      : `${b.cls} text-white shadow-sm`
                  }`}
                >
                  {quickLoading === b.key && <Spinner />}
                  {quickLoading === b.key ? "Loading…" : b.label}
                </button>
              ))}
              {rows.length > 0 && (
                <ExportButton
                  fetchData={async () => exportRows()}
                  filename="Freezer_NFC_Report"
                />
              )}
            </div>
          </div>
        </div>

        {/* ── RULE CHECK ── */}
        {ruleCheck && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm px-4 py-2.5 shrink-0 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-widest mr-2">
              Rule Check
            </span>
            {CHECKS.map((c) => {
              const v = ruleCheck[c.key] ?? 0;
              const bad = c.mustBeZero && v !== 0;
              return (
                <span
                  key={c.key}
                  className={`flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full font-medium ${
                    bad
                      ? "bg-rose-100 text-rose-700"
                      : c.mustBeZero
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {bad && <AlertTriangle className="w-3.5 h-3.5" />}
                  {c.label}: <b className="font-mono">{v}</b>
                </span>
              );
            })}
          </div>
        )}

        {/* ── TABLE ── */}
        <div className="flex-1 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col min-h-0">
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-100 shrink-0">
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-widest">
                FG Details
              </span>
              {typeFilter && (
                <span className="flex items-center gap-1 text-xs bg-blue-100 text-blue-700 px-2.5 py-1 rounded-full font-medium">
                  {typeFilter}
                  <button
                    onClick={() => setTypeFilter(null)}
                    className="ml-1 hover:text-red-500 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              )}
            </div>
            <div className="flex items-center gap-3">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search FG / foaming / NFC / MAC / asset"
                className="border border-slate-300 rounded-lg px-3 py-1.5 text-xs w-64 focus:outline-none focus:ring-2 focus:ring-blue-400"
              />
              <span className="text-[11px] text-slate-400 whitespace-nowrap">
                {rows.length > 0
                  ? sorted.length === rows.length
                    ? `${rows.length} records`
                    : `${sorted.length} of ${rows.length} records`
                  : ""}
              </span>
            </div>
          </div>
          <div className="flex-1 overflow-auto">
            {loading ? (
              <div className="flex items-center justify-center h-full gap-2 text-blue-600">
                <Spinner cls="w-5 h-5" />
                <span className="text-sm">Running freezer NFC checks…</span>
              </div>
            ) : (
              <table className="min-w-[1500px] w-full text-xs text-left border-separate border-spacing-0">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-slate-100">
                    <th className="px-3 py-2.5 font-semibold text-slate-600 border-b border-slate-200 whitespace-nowrap">
                      Sr. No.
                    </th>
                    {COLUMNS.map((col) => (
                      <th
                        key={col.key}
                        onClick={() => requestSort(col.key)}
                        className="px-3 py-2.5 font-semibold text-slate-600 border-b border-slate-200 whitespace-nowrap cursor-pointer hover:bg-slate-200 transition-colors"
                      >
                        <span className="flex items-center">
                          {col.label}
                          <SortIcon
                            active={sortConfig.key === col.key}
                            dir={sortConfig.direction}
                          />
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sorted.length > 0 ? (
                    sorted.map((r, idx) => (
                      <tr
                        key={r.FG_Serial}
                        className="hover:bg-blue-50/60 transition-colors even:bg-slate-50/40"
                      >
                        <td className="px-3 py-2 border-b border-slate-100 font-mono text-slate-400 whitespace-nowrap">
                          {idx + 1}
                        </td>
                        {COLUMNS.map((c) => (
                          <td
                            key={c.key}
                            className={`px-3 py-2 border-b border-slate-100 whitespace-nowrap ${
                              c.key === "FG_Serial"
                                ? "font-mono font-medium text-slate-800"
                                : c.date
                                    ? "font-mono text-[10px] text-slate-500"
                                    : c.mono
                                      ? "font-mono text-slate-600"
                                      : "text-slate-700"
                            }`}
                          >
                            {c.date ? (
                              fmtDT(r[c.key])
                            ) : (
                              r[c.key]
                            )}
                          </td>
                        ))}
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={COLUMNS.length + 1} className="py-16 text-center">
                        <div className="flex flex-col items-center gap-3 text-slate-400">
                          <PackageOpen className="w-12 h-12 opacity-20" strokeWidth={1.2} />
                          <p className="text-sm">
                            No data found. Select the FG label range and click Query.
                          </p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default FreezerNFCReport;
