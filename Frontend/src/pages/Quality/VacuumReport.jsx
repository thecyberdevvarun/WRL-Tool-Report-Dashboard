import { useState, useEffect, useMemo, Fragment } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import {
  BarChart,
  Bar,
  Legend,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
  ReferenceLine,
} from "recharts";
import {
  Search,
  RotateCcw,
  ChevronDown,
  ChevronRight,
  Loader2,
} from "lucide-react";
import ExportButton from "../../components/ui/ExportButton";
import DateTimePicker from "../../components/ui/DateTimePicker";
import SelectField from "../../components/ui/SelectField";
import { baseURL } from "../../assets/assets";
import {
  getTodayRange,
  getYesterdayRange,
  getMTDRange,
  formatDateTimeLocal,
} from "../../utils/dateUtils";

/* ───── Dashboard ───── */
const RESULTS = [
  ["PASS", "#059669"],
  ["FAIL", "#e11d48"],
  ["ERROR", "#d97706"],
];
const pad = (n) => String(n).padStart(2, "0");
const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}%` : "—");

// Read the hour straight from the string: new Date() would shift it by the browser timezone
const hourKey = (v) => String(v).slice(0, 13); // "YYYY-MM-DDTHH"

const emptyRow = (label) => ({
  label,
  total: 0,
  PASS: 0,
  FAIL: 0,
  ERROR: 0,
  mins: 0,
  timed: 0,
});

const add = (row, r) => {
  row.total += 1;
  if (r.FinalResult in row) row[r.FinalResult] += 1;
  if (r.DurationMinutes != null) {
    row.mins += Number(r.DurationMinutes);
    row.timed += 1;
  }
};

const groupBy = (data, keyFn) => {
  const map = new Map();
  data.forEach((r) => {
    const key = keyFn(r) ?? "—";
    if (!map.has(key)) map.set(key, emptyRow(key));
    add(map.get(key), r);
  });
  return [...map.values()];
};

// Every hour from first to last test, so idle hours show as 0
const timeline = (data) => {
  const found = new Map(
    groupBy(
      data.filter((r) => r.StartTime),
      (r) => hourKey(r.StartTime),
    ).map((x) => [x.label, x]),
  );
  const keys = [...found.keys()].sort();
  if (!keys.length) return [];
  const rows = [];
  const last = Date.parse(`${keys.at(-1)}:00:00Z`);
  for (let t = Date.parse(`${keys[0]}:00:00Z`); t <= last; t += 3600000) {
    const key = new Date(t).toISOString().slice(0, 13);
    const label = `${key.slice(8, 10)}/${key.slice(5, 7)} ${key.slice(11)}:00`;
    rows.push({ ...(found.get(key) ?? emptyRow()), label });
  }
  return rows;
};

const Card = ({ title, children }) => (
  <section className="bg-white border border-slate-200 rounded-xl p-4 min-w-0">
    <h2 className="text-sm font-semibold text-slate-700 mb-3">{title}</h2>
    {children}
  </section>
);

const Table = ({ first, rows }) => (
  <div className="overflow-auto max-h-72">
    <table className="w-full text-xs text-right tabular-nums">
      <thead className="sticky top-0 bg-white text-slate-500">
        <tr>
          {[first, "Scans", "Pass", "Fail", "Error", "Pass %", "Avg min"].map(
            (h) => (
              <th
                key={h}
                className="px-2 py-2 border-b border-slate-300 first:text-left"
              >
                {h}
              </th>
            ),
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} className="border-b border-slate-100">
            <td className="px-2 py-1.5 text-left">{r.label}</td>
            <td className="px-2 font-semibold">{r.total}</td>
            <td className="px-2 text-emerald-700">{r.PASS}</td>
            <td className="px-2 text-rose-700">{r.FAIL}</td>
            <td className="px-2 text-amber-700">{r.ERROR}</td>
            <td className="px-2">{pct(r.PASS, r.total)}</td>
            <td className="px-2">
              {r.timed ? (r.mins / r.timed).toFixed(1) : "—"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

function VacuumDashboard({ data }) {
  const [mode, setMode] = useState(null);

  const d = useMemo(() => {
    const hours = timeline(data);
    const hourOfDay = Array.from({ length: 24 }, (_, h) =>
      emptyRow(`${pad(h)}:00`),
    );
    data.forEach((r) => {
      if (r.StartTime)
        add(hourOfDay[Number(String(r.StartTime).slice(11, 13))], r);
    });
    const all = emptyRow("All");
    data.forEach((r) => add(all, r));
    const active = hours.filter((h) => h.total);
    return {
      hours,
      hourOfDay,
      all,
      active: active.length,
      peak: active.reduce((a, b) => (b.total > (a?.total ?? 0) ? b : a), null),
      units: new Set(data.map((r) => r.SerialNo)).size,
      lines: groupBy(data, (r) => r.LineName),
      models: groupBy(data, (r) => r.ModelName).sort(
        (a, b) => b.total - a.total,
      ),
      gauges: groupBy(data, (r) => r.GaugeId),
    };
  }, [data]);

  const view = mode ?? (d.hours.length > 48 ? "day" : "each");
  const chart = view === "each" ? d.hours : d.hourOfDay;

  const kpis = [
    ["Total scans", d.all.total],
    ["Unique serials", d.units],
    ["Pass rate", pct(d.all.PASS, d.all.total)],
    ["Failed / error", `${d.all.FAIL} / ${d.all.ERROR}`],
    [
      "Scans per active hour",
      d.active ? (d.all.total / d.active).toFixed(1) : "—",
    ],
    ["Peak hour", d.peak ? `${d.peak.label} (${d.peak.total})` : "—"],
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {kpis.map(([label, value]) => (
          <div
            key={label}
            className="bg-white border border-slate-200 rounded-xl p-3"
          >
            <p className="text-lg font-bold text-slate-800 tabular-nums">
              {value}
            </p>
            <p className="text-[11px] text-slate-500">{label}</p>
          </div>
        ))}
      </div>

      <Card title="Scans per hour">
        <div className="flex gap-2 mb-3">
          {[
            ["each", "Each hour"],
            ["day", "By hour of day"],
          ].map(([key, label]) => (
            <button
              key={key}
              onClick={() => setMode(key)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold ${view === key ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chart}>
              <CartesianGrid
                strokeDasharray="4 4"
                vertical={false}
                stroke="#e2e8f0"
              />
              <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={8} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={32} />
              <Tooltip contentStyle={{ fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {RESULTS.map(([key, color]) => (
                <Bar key={key} dataKey={key} stackId="a" fill={color} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <Card title="Hourly breakdown">
          <Table
            first="Hour"
            rows={d.hourOfDay
              .filter((r) => r.total)
              .map((r) => ({ ...r, label: `${parseInt(r.label, 10)}:00` }))}
          />
        </Card>
        <Card title="By line">
          <Table first="Line" rows={d.lines} />
        </Card>
        <Card title="By model">
          <Table first="Model" rows={d.models} />
        </Card>
        <Card title="By gauge">
          <Table first="Gauge" rows={d.gauges} />
        </Card>
      </div>
    </div>
  );
}

/* ───── Report page ───── */
const QUICK = [
  ["yesterday", "Yesterday", getYesterdayRange, "bg-amber-500"],
  ["today", "Today", getTodayRange, "bg-emerald-600"],
  ["thisMonth", "MTD", getMTDRange, "bg-indigo-600"],
];
const HEADERS = [
  "",
  "Start Time",
  "End Time",
  "Line",
  "Model",
  "Serial No",
  "Gauge",
  "Duration (min)",
  "Upper Limit",
  "Result",
];
const BADGE = {
  PASS: "bg-emerald-50 text-emerald-700 border-emerald-200",
  FAIL: "bg-rose-50 text-rose-700 border-rose-200",
  ERROR: "bg-amber-50 text-amber-700 border-amber-200",
};

const toAPIDateTime = (v) =>
  (v.length === 16 ? `${v}:00` : v.slice(0, 19)).replace("T", " ");
const fmtDate = (v) => v?.replace("T", " ").replace("Z", "") ?? "—";
const fmtClock = (v) => String(v).slice(11, 19);
const duration = (v) => (v != null ? Number(v).toFixed(1) : "—");

const Badge = ({ result }) => (
  <span
    className={`px-2.5 py-1 rounded border text-xs font-semibold ${BADGE[result] ?? "bg-slate-50 text-slate-600 border-slate-200"}`}
  >
    {result}
  </span>
);

/* Expanded row: stats, chart and every reading */
const TrendDetail = ({ upper, readings }) => {
  if (!readings)
    return (
      <p className="py-10 text-center text-slate-400">Loading readings…</p>
    );
  if (!readings.length)
    return (
      <p className="py-10 text-center text-slate-400">
        No readings for this test.
      </p>
    );

  const vals = readings.map((r) => r.Vacuum).filter((v) => v !== null);
  const f = (v) => (vals.length ? v.toFixed(3) : "—");
  const stats = [
    ["Min (mbar)", f(Math.min(...vals))],
    ["Max (mbar)", f(Math.max(...vals))],
    ["Avg (mbar)", f(vals.reduce((a, b) => a + b, 0) / vals.length)],
    ["Last (mbar)", f(vals.at(-1) ?? 0)],
    ["Readings", readings.length],
  ];

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1.6fr_1fr] gap-4">
      <div className="flex flex-col gap-3 min-w-0">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {stats.map(([label, value]) => (
            <div
              key={label}
              className="bg-white border border-slate-200 rounded-lg py-2 text-center"
            >
              <p className="font-bold text-slate-700">{value}</p>
              <p className="text-[11px] text-slate-400">{label}</p>
            </div>
          ))}
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3 h-60">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={readings} margin={{ top: 8, right: 16 }}>
              <CartesianGrid
                strokeDasharray="4 4"
                stroke="#e2e8f0"
                vertical={false}
              />
              <XAxis dataKey="time" tick={{ fontSize: 10 }} minTickGap={40} />
              <YAxis tick={{ fontSize: 10 }} width={44} />
              <Tooltip formatter={(v) => [`${v} mbar`, "Vacuum"]} />
              {upper != null && (
                <ReferenceLine
                  y={upper}
                  stroke="#ef4444"
                  strokeDasharray="4 4"
                  label={{
                    value: `UL (${upper})`,
                    fontSize: 10,
                    fill: "#ef4444",
                  }}
                />
              )}
              <Line
                type="monotone"
                dataKey="Vacuum"
                stroke="#2563eb"
                strokeWidth={2}
                dot={{ r: 2 }}
                connectNulls
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-auto max-h-80">
        <table className="w-full text-xs text-center">
          <thead className="sticky top-0 bg-white">
            <tr>
              {["Sr.No.", "Time", "Vacuum (mbar)", "Upper Limit", "Result"].map(
                (h) => (
                  <th key={h} className="px-3 py-2 border-b border-slate-300">
                    {h}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {readings.map((r, i) => (
              <tr key={i} className="border-b border-slate-200">
                <td className="py-1.5 text-slate-400">{i + 1}</td>
                <td>{r.time}</td>
                <td className="font-semibold text-blue-600">
                  {r.Vacuum ?? "–"}
                </td>
                <td>{r.limit ?? "—"}</td>
                <td>
                  <Badge result={r.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const VacuumReport = () => {
  const [loading, setLoading] = useState(false);
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [lineName, setLineName] = useState("");
  const [lineOptions, setLineOptions] = useState([]);
  const [result, setResult] = useState("All");
  const [reportData, setReportData] = useState([]);
  const [activeFilter, setActiveFilter] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [expandedId, setExpandedId] = useState(null);
  const [trendCache, setTrendCache] = useState({});
  const [tab, setTab] = useState("dashboard");

  useEffect(() => {
    axios
      .get(`${baseURL}quality/vacuum-report/lines`)
      .then((res) =>
        setLineOptions(
          (res.data?.data ?? []).map((l) => ({ label: l, value: l })),
        ),
      )
      .catch(() => toast.error("Failed to load lines."));
  }, []);

  const fetchData = async (start, end) => {
    if (!start || !end)
      return toast.error("Please select both start and end date/time.");
    setLoading(true);
    setExpandedId(null);
    setTrendCache({});
    try {
      const params = {
        startDate: toAPIDateTime(start),
        endDate: toAPIDateTime(end),
      };
      if (lineName) params.lineName = lineName;
      if (result !== "All") params.result = result;
      const res = await axios.get(`${baseURL}quality/vacuum-report`, {
        params,
      });
      setReportData(res.data?.data ?? []);
    } catch (error) {
      console.error(error);
      setReportData([]);
      toast.error("Failed to fetch Vacuum Report.");
    } finally {
      setLoading(false);
    }
  };

  const quickFilter = (key, getRange) => {
    const { startDate, endDate } = getRange();
    const start = formatDateTimeLocal(startDate);
    const end = formatDateTimeLocal(endDate);
    setStartTime(start);
    setEndTime(end);
    setActiveFilter(key);
    fetchData(start, end);
  };

  const handleClear = () => {
    setStartTime("");
    setEndTime("");
    setLineName("");
    setResult("All");
    setSearchTerm("");
    setReportData([]);
    setActiveFilter("");
    setExpandedId(null);
    setTrendCache({});
  };

  const toggleRow = async (row) => {
    const id = row.TestId;
    if (expandedId === id) return setExpandedId(null);
    setExpandedId(id);
    if (trendCache[id]) return;
    try {
      const res = await axios.get(
        `${baseURL}quality/vacuum-report/${id}/trend`,
      );
      const readings = (res.data?.data ?? []).map((r) => {
        const Vacuum =
          r.Vacuum == null || isNaN(Number(r.Vacuum)) ? null : Number(r.Vacuum);
        const limit = row.UpperLimit;
        const status =
          r.Result ??
          (Vacuum === null
            ? "ERROR"
            : limit != null && Vacuum > Number(limit)
              ? "FAIL"
              : "PASS");
        return { Vacuum, limit, status, time: fmtClock(r.LogTime) };
      });
      setTrendCache((prev) => ({ ...prev, [id]: readings }));
    } catch (error) {
      console.error(error);
      setExpandedId(null);
      toast.error("Failed to fetch vacuum trend.");
    }
  };

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return reportData;
    return reportData.filter((r) =>
      [r.ModelName, r.SerialNo, r.LineName, r.FinalResult].some((v) =>
        String(v ?? "")
          .toLowerCase()
          .includes(q),
      ),
    );
  }, [reportData, searchTerm]);

  const exportData = filtered.map((r) => ({
    "Start Time": fmtDate(r.StartTime),
    "End Time": fmtDate(r.EndTime),
    Line: r.LineName,
    Model: r.ModelName,
    "Serial No": r.SerialNo,
    "Gauge Id": r.GaugeId,
    "Duration (min)": duration(r.DurationMinutes),
    "Upper Limit (mbar)": r.UpperLimit,
    Result: r.FinalResult,
  }));

  const hasData = reportData.length > 0;

  return (
    <div className="h-full flex flex-col bg-slate-100 overflow-hidden">
      <header className="bg-white border-b border-slate-200 px-5 py-3">
        <h1 className="text-lg font-bold text-slate-800">Vacuum Report</h1>
        <p className="text-[11px] text-slate-400">
          Pirani gauge leak test, Quality Analytics
        </p>
      </header>

      <div className="flex-1 overflow-auto p-4 flex flex-col gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap gap-3 items-end">
          <DateTimePicker
            label="Start Time"
            name="startTime"
            value={startTime}
            onChange={(e) => {
              setStartTime(e.target.value);
              setActiveFilter("custom");
            }}
          />
          <DateTimePicker
            label="End Time"
            name="endTime"
            value={endTime}
            onChange={(e) => {
              setEndTime(e.target.value);
              setActiveFilter("custom");
            }}
          />
          <SelectField
            label="Line"
            name="lineName"
            value={lineName}
            options={[{ value: "", label: "All Lines" }, ...lineOptions]}
            onChange={(e) => setLineName(e.target.value)}
          />
          <SelectField
            label="Result"
            name="result"
            value={result}
            options={["All", "PASS", "FAIL", "ERROR"].map((v) => ({
              label: v,
              value: v,
            }))}
            onChange={(e) => setResult(e.target.value)}
          />
          <input
            aria-label="Search"
            placeholder="Model, Serial No, Line…"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="px-3 py-2 border border-slate-200 rounded-lg text-xs"
          />
          <button
            onClick={() => {
              setActiveFilter("custom");
              fetchData(startTime, endTime);
            }}
            disabled={loading || !startTime || !endTime}
            className="flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-semibold bg-blue-600 text-white disabled:bg-slate-200 disabled:text-slate-400"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}{" "}
            Query
          </button>
          {QUICK.map(([key, label, getRange, color]) => (
            <button
              key={key}
              disabled={loading}
              onClick={() => quickFilter(key, getRange)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold text-white disabled:opacity-50 ${color} ${activeFilter === key ? "ring-2 ring-offset-1 ring-slate-400" : ""}`}
            >
              {label}
            </button>
          ))}
          <button
            onClick={handleClear}
            title="Clear All"
            className="p-2 rounded-lg border border-slate-200 text-slate-600"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          {hasData && (
            <ExportButton data={exportData} filename="Vacuum_Report" />
          )}
        </div>

        {loading && (
          <p className="py-16 text-center text-slate-400">
            Fetching Vacuum records…
          </p>
        )}
        {!loading && !hasData && (
          <p className="py-16 text-center text-sm text-slate-500">
            {activeFilter
              ? "No records found. Try adjusting your filters and press Query."
              : "Select a date range to load Vacuum report data."}
          </p>
        )}

        {!loading && hasData && (
          <>
            <div className="flex gap-2">
              {["dashboard", "records"].map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`px-4 py-1.5 rounded-lg text-sm font-semibold capitalize ${tab === t ? "bg-slate-800 text-white" : "bg-white text-slate-600 border border-slate-200"}`}
                >
                  {t}
                </button>
              ))}
            </div>

            {tab === "dashboard" ? (
              <div className="shrink-0">
                <VacuumDashboard data={filtered} />
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-slate-200 overflow-auto">
                <p className="px-4 py-2 text-[11px] text-slate-400">
                  {filtered.length} of {reportData.length} records. Click a row
                  for its trend.
                </p>
                <table className="min-w-full text-xs text-left whitespace-nowrap">
                  <thead className="bg-slate-100">
                    <tr>
                      {HEADERS.map((h) => (
                        <th key={h} className="px-3 py-2.5">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((r) => {
                      const open = expandedId === r.TestId;
                      const cells = [
                        fmtDate(r.StartTime),
                        fmtDate(r.EndTime),
                        r.LineName,
                        r.ModelName,
                        r.SerialNo,
                        r.GaugeId,
                        duration(r.DurationMinutes),
                        r.UpperLimit ?? "—",
                      ];
                      return (
                        <Fragment key={r.TestId}>
                          <tr
                            onClick={() => toggleRow(r)}
                            className={`cursor-pointer border-b border-slate-100 ${open ? "bg-emerald-50" : "hover:bg-blue-50"}`}
                          >
                            <td className="px-3 py-2">
                              {open ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                            </td>
                            {cells.map((c, i) => (
                              <td key={i} className="px-3 py-2">
                                {c}
                              </td>
                            ))}
                            <td className="px-3 py-2">
                              <Badge result={r.FinalResult} />
                            </td>
                          </tr>
                          {open && (
                            <tr>
                              <td
                                colSpan={HEADERS.length}
                                className="bg-slate-50 p-4 whitespace-normal"
                              >
                                <TrendDetail
                                  upper={r.UpperLimit}
                                  readings={trendCache[r.TestId]}
                                />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default VacuumReport;
