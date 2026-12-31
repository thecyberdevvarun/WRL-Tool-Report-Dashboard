import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import {
  ResponsiveContainer, ComposedChart, BarChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from "recharts";
import { RefreshCw, X, Info } from "lucide-react";
import { baseURL } from "../../assets/assets";
import ExportButton from "../../components/ui/ExportButton";

// FG Cycle Time — how long units take on final assembly to reach FG label
// print. Numbers come from GET /audit-report/fg-cycle-time.

const TABS = ["By Model", "By Date & Shift", "By Line", "Station to Station"];
const iso = (d) => d.toLocaleDateString("en-CA");
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };
const n0 = (v) => (v == null ? "—" : Number(v).toLocaleString("en-IN"));

// Minutes → "45m", "6h 35m", "2d 4h".
const dur = (m) => {
  if (m == null) return "—";
  if (m < 1) return `${Math.round(m * 60)}s`;
  if (m < 60) return `${Math.round(m)}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${Math.round(m % 60)}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
};
const hours = (m) => (m == null ? null : Math.round((m / 60) * 10) / 10);

const Card = ({ label, value, sub, tone = "text-gray-900" }) => (
  <div className="bg-white rounded-xl border border-gray-200 p-3 shadow-sm">
    <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</div>
    <div className={`text-2xl font-bold mt-1 ${tone}`}>{value}</div>
    {sub && <div className="text-[11px] text-gray-500 mt-0.5">{sub}</div>}
  </div>
);

const Panel = ({ title, note, right, children }) => (
  <section className="bg-white rounded-xl border border-gray-200 shadow-sm p-4">
    <div className="flex items-center justify-between gap-2 mb-2">
      <h3 className="text-sm font-bold text-gray-800">{title}</h3>
      {right}
    </div>
    {note && <p className="text-[11px] text-gray-500 mb-3">{note}</p>}
    {children}
  </section>
);

const Table = ({ rows, cols, onRowClick, initialSort }) => {
  const [sort, setSort] = useState(initialSort || null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    return [...rows].sort((a, b) => {
      const x = a[sort.key], y = b[sort.key];
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === "number" ? x - y : String(x).localeCompare(String(y))) * sort.dir;
    });
  }, [rows, sort]);
  return (
    <div className="overflow-auto max-h-[540px] border border-gray-100 rounded-lg">
      <table className="w-full text-xs">
        <thead className="bg-gray-50 sticky top-0 z-10">
          <tr>
            {cols.map((c) => (
              <th key={c.key} scope="col" onClick={() => setSort((s) => ({ key: c.key, dir: s?.key === c.key ? -s.dir : -1 }))}
                className={`px-2 py-2 font-semibold text-gray-600 whitespace-nowrap cursor-pointer select-none ${c.left ? "text-left" : "text-right"}`}>
                {c.label}{sort?.key === c.key ? (sort.dir > 0 ? " ▲" : " ▼") : ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => (
            <tr key={i} onClick={onRowClick ? () => onRowClick(r) : undefined}
              className={`border-t border-gray-100 ${onRowClick ? "cursor-pointer hover:bg-indigo-50" : ""}`}>
              {cols.map((c) => (
                <td key={c.key} className={`px-2 py-1.5 whitespace-nowrap ${c.left ? "text-left" : "text-right"} ${c.tone ? c.tone(r[c.key], r) : ""}`}>
                  {c.render ? c.render(r[c.key], r) : c.fmt ? c.fmt(r[c.key]) : r[c.key] ?? "—"}
                </td>
              ))}
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={cols.length} className="px-2 py-6 text-center text-gray-400">No data for this selection</td></tr>}
        </tbody>
      </table>
    </div>
  );
};

// Columns shared by the model / line / shift / day tables.
const timeCols = [
  { key: "units", label: "Units", fmt: n0 },
  { key: "assemblyAvgMin", label: "Avg (comp scan → FG)", fmt: dur, tone: () => "font-semibold text-indigo-700" },
  { key: "assemblyMinMin", label: "Min", fmt: dur },
  { key: "assemblyMaxMin", label: "Max", fmt: dur },
  { key: "assemblyOver24h", label: "> 24 h", fmt: n0, tone: (v) => (v > 0 ? "text-amber-700 font-semibold" : "") },
  { key: "totalAvgMin", label: "Avg (first stamp → FG)", fmt: dur, tone: () => "font-semibold" },
  { key: "totalMinMin", label: "Min", fmt: dur },
  { key: "totalMaxMin", label: "Max", fmt: dur },
];
// Excel: keep minutes as numbers and add hours.
const forExcel = (rows) => rows.map((r) => {
  const out = {};
  for (const [k, v] of Object.entries(r)) {
    out[k] = v;
    if (/Min$/.test(k) && typeof v === "number") out[k.replace(/Min$/, "Hours")] = hours(v);
  }
  return out;
});

export default function FgCycleTime() {
  const [range, setRange] = useState({ startDate: daysAgo(7), endDate: iso(new Date()) });
  const [filters, setFilters] = useState({ model: "", line: "" });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState("By Model");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.get(`${baseURL}audit-report/fg-cycle-time`, { params: { ...range, ...filters } });
      setData(res.data.data);
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to load FG cycle time");
    } finally {
      setLoading(false);
    }
  }, [range, filters]);
  useEffect(() => { load(); }, [load]);

  const k = data?.kpis;
  const dayChart = (data?.byDay || []).map((d) => ({ ...d, label: d.date.slice(5), avgH: hours(d.assemblyAvgMin), avgHA: hours(d.assemblyAvgMinA), avgHB: hours(d.assemblyAvgMinB) }));
  const stationLines = [...new Set((data?.stations || []).map((s) => s.line))];

  return (
    <div className="p-4 space-y-4 bg-gray-50 min-h-screen">
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="text-lg font-bold text-gray-900">FG Cycle Time</h1>
          <p className="text-xs text-gray-500">How long units take on final assembly to reach FG label print</p>
        </div>
        <label className="text-xs text-gray-600">From
          <input type="date" value={range.startDate} max={range.endDate}
            onChange={(e) => setRange((r) => ({ ...r, startDate: e.target.value }))}
            className="block mt-1 border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
        </label>
        <label className="text-xs text-gray-600">To
          <input type="date" value={range.endDate} min={range.startDate}
            onChange={(e) => setRange((r) => ({ ...r, endDate: e.target.value }))}
            className="block mt-1 border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
        </label>
        <div className="flex gap-1">
          {[[0, "Today"], [7, "7D"], [30, "30D"], [90, "90D"]].map(([d, l]) => (
            <button key={l} type="button" onClick={() => setRange({ startDate: daysAgo(d), endDate: iso(new Date()) })}
              className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-gray-300 hover:bg-gray-100">{l}</button>
          ))}
        </div>
        <label className="text-xs text-gray-600">Line
          <select value={filters.line} onChange={(e) => setFilters((f) => ({ ...f, line: e.target.value }))}
            className="block mt-1 border border-gray-300 rounded-lg px-2 py-1.5 text-sm">
            <option value="">All lines</option>
            {(data?.lineOptions || []).map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>
        <label className="text-xs text-gray-600">Model
          <select value={filters.model} onChange={(e) => setFilters((f) => ({ ...f, model: e.target.value }))}
            className="block mt-1 border border-gray-300 rounded-lg px-2 py-1.5 text-sm max-w-[240px]">
            <option value="">All models</option>
            {(data?.modelOptions || []).map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>
        <button type="button" onClick={load} disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50">
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> {loading ? "Loading…" : "Refresh"}
        </button>
      </div>

      {(filters.model || filters.line) && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-gray-500">Showing:</span>
          {Object.entries(filters).filter(([, v]) => v).map(([key, v]) => (
            <button key={key} type="button" onClick={() => setFilters((f) => ({ ...f, [key]: "" }))}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-indigo-100 text-indigo-800 font-semibold">
              {key}: {v} <X size={12} />
            </button>
          ))}
        </div>
      )}

      {loading && !data && <div className="p-10 text-center text-gray-500">Reading station stamps… (a month takes about 10 seconds, six months about 40)</div>}

      {data && (
        <>
          {!k.units && (
            <div className="p-4 rounded-xl bg-amber-50 text-amber-800 text-sm flex items-center gap-2">
              <Info size={16} /> No FG label prints in this period. Pick another date range.
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <Card label="Units printed" value={n0(k.units)} sub={`${n0(data.byModel.length)} models`} />
            <Card label="Avg final assembly" value={dur(k.assemblyAvgMin)} tone="text-indigo-700" sub="component scan → FG print" />
            <Card label="Fastest / slowest" value={`${dur(k.assemblyMinMin)} / ${dur(k.assemblyMaxMin)}`} sub="final assembly" />
            <Card label="Avg total" value={dur(k.totalAvgMin)} sub={`first stamp → FG · ${dur(k.totalMinMin)}–${dur(k.totalMaxMin)}`} />
            <Card label="Units over 24 h" value={n0(k.assemblyOver24h)} tone={k.assemblyOver24h ? "text-amber-700" : "text-emerald-600"}
              sub={`final assembly · ${n0(k.totalOver24h)} over 24 h in total`} />
            <Card label="Slowest step" value={dur(k.bottleneck?.avgMin)} tone="text-red-600" sub={k.bottleneck?.step || "—"} />
          </div>

          <div className="flex flex-wrap gap-1 border-b border-gray-200" role="tablist">
            {TABS.map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                className={`px-3 py-2 text-sm font-semibold rounded-t-lg ${tab === t ? "bg-white border border-b-white border-gray-200 text-indigo-700 -mb-px" : "text-gray-500 hover:text-gray-800"}`}>
                {t}
              </button>
            ))}
          </div>

          {tab === "By Model" && (
            <Panel title="Time to FG print by model" note="Click a model to focus on it. '> 24 h' = units that sat over a day (hold / rework); they pull the average up."
              right={<ExportButton data={forExcel(data.byModel)} filename="FG_CycleTime_ByModel" label="Excel" />}>
              <Table rows={data.byModel} onRowClick={(r) => setFilters((f) => ({ ...f, model: r.model }))} cols={[
                { key: "model", label: "Model", left: true },
                { key: "line", label: "Line", left: true },
                ...timeCols,
              ]} />
            </Panel>
          )}

          {tab === "By Date & Shift" && (
            <div className="space-y-4">
              <Panel title="Average final-assembly time per day (hours)" note="By FG print time. A day runs 08:00 → 08:00.">
                <ResponsiveContainer width="100%" height={300}>
                  <ComposedChart data={dayChart}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" />
                    <XAxis dataKey="label" fontSize={10} />
                    <YAxis yAxisId="h" fontSize={10} unit=" h" />
                    <YAxis yAxisId="u" orientation="right" fontSize={10} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar yAxisId="u" dataKey="units" name="Units printed" fill="#e2e8f0" />
                    <Line yAxisId="h" dataKey="avgHA" name="Shift A avg (h)" stroke="#6366f1" strokeWidth={2} dot={false} />
                    <Line yAxisId="h" dataKey="avgHB" name="Shift B avg (h)" stroke="#f59e0b" strokeWidth={2} dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </Panel>
              <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                <Panel title="By shift" right={<ExportButton data={forExcel(data.byShift)} filename="FG_CycleTime_ByShift" label="Excel" />}>
                  <Table rows={data.byShift} cols={[
                    { key: "label", label: "Shift", left: true },
                    { key: "units", label: "Units", fmt: n0 },
                    { key: "assemblyAvgMin", label: "Avg assembly", fmt: dur, tone: () => "font-semibold text-indigo-700" },
                    { key: "assemblyMaxMin", label: "Max", fmt: dur },
                    { key: "totalAvgMin", label: "Avg total", fmt: dur },
                  ]} />
                </Panel>
                <div className="xl:col-span-2">
                  <Panel title="By date" right={<ExportButton data={forExcel(data.byDay)} filename="FG_CycleTime_ByDate" label="Excel" />}>
                    <Table rows={data.byDay} initialSort={{ key: "date", dir: -1 }} cols={[
                      { key: "date", label: "Date", left: true },
                      { key: "units", label: "Units", fmt: n0 },
                      { key: "assemblyAvgMin", label: "Avg assembly", fmt: dur, tone: () => "font-semibold text-indigo-700" },
                      { key: "unitsA", label: "Shift A units", fmt: n0 },
                      { key: "assemblyAvgMinA", label: "Shift A avg", fmt: dur },
                      { key: "unitsB", label: "Shift B units", fmt: n0 },
                      { key: "assemblyAvgMinB", label: "Shift B avg", fmt: dur },
                      { key: "assemblyMaxMin", label: "Max", fmt: dur },
                      { key: "totalAvgMin", label: "Avg total", fmt: dur },
                    ]} />
                  </Panel>
                </div>
              </div>
            </div>
          )}

          {tab === "By Line" && (
            <Panel title="Time to FG print by line" note="VISI coolers share the FZ / CHOC FG station but follow their own VISI stations, so they are shown separately. Click a line to focus on it."
              right={<ExportButton data={forExcel(data.byLine)} filename="FG_CycleTime_ByLine" label="Excel" />}>
              <Table rows={data.byLine} onRowClick={(r) => setFilters((f) => ({ ...f, line: r.line }))} cols={[
                { key: "line", label: "Line", left: true },
                ...timeCols,
              ]} />
            </Panel>
          )}

          {tab === "Station to Station" && (
            <div className="space-y-4">
              {stationLines.map((ln) => {
                const steps = data.stations.filter((s) => s.line === ln);
                return (
                  <Panel key={ln} title={`${ln} — time between stations`}
                    note="Average time from one station's Complete stamp to the next, in route order. The longest bars are where units wait. Brazing steps are stamped together, so they show ~0."
                    right={<ExportButton data={forExcel(steps)} filename={`FG_CycleTime_Stations_${ln.replace(/\W+/g, "_")}`} label="Excel" />}>
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                      <ResponsiveContainer width="100%" height={Math.max(220, steps.length * 24 + 40)}>
                        <BarChart data={steps.map((s) => ({ ...s, avgH: hours(s.avgMin) }))} layout="vertical" margin={{ left: 20 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" />
                          <XAxis type="number" fontSize={10} unit=" h" />
                          <YAxis type="category" dataKey="step" fontSize={9} width={300} interval={0} />
                          <Tooltip formatter={(v) => [`${v} h`, "Avg wait + work"]} labelFormatter={(_, p) => p?.[0]?.payload?.step || ""} />
                          <Bar dataKey="avgH" name="Avg (h)" fill="#6366f1" />
                        </BarChart>
                      </ResponsiveContainer>
                      <Table rows={steps} cols={[
                        { key: "step", label: "From → to", left: true },
                        { key: "units", label: "Units", fmt: n0 },
                        { key: "avgMin", label: "Avg", fmt: dur, tone: () => "font-semibold" },
                        { key: "minMin", label: "Min", fmt: dur },
                        { key: "maxMin", label: "Max", fmt: dur },
                        { key: "sharePct", label: "Share", fmt: (v) => (v == null ? "—" : `${v}%`), tone: (v) => (v >= 20 ? "text-red-600 font-bold" : "") },
                      ]} />
                    </div>
                  </Panel>
                );
              })}
              {!stationLines.length && <p className="text-xs text-gray-400">No station data for this selection.</p>}
            </div>
          )}

          <p className="text-[11px] text-gray-400">Rules: {Object.values(data.rules).join(" · ")}.</p>
        </>
      )}
    </div>
  );
}
