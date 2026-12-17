import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { Bar } from "react-chartjs-2";
import {
  Chart as ChartJS,
  BarElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
  LineElement,
  PointElement,
} from "chart.js";
import toast from "react-hot-toast";
import {
  Truck,
  ArrowDownToLine,
  Recycle,
  Layers,
  Search,
  Calendar,
  History,
  CalendarDays,
  CalendarRange,
  RefreshCw,
  Loader2,
  Zap,
  Timer,
  ShieldAlert,
  Scale,
  LogIn,
  LogOut,
  Warehouse,
} from "lucide-react";
import { baseURL } from "../../assets/assets";
import { formatISODateString } from "../../utils/dateUtils";

ChartJS.register(
  BarElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
  LineElement,
  PointElement,
);

const TYPES = {
  loading: { label: "Loading", icon: Truck, color: "#3b82f6" },
  unloading: { label: "Unloading", icon: ArrowDownToLine, color: "#10b981" },
  scrap: { label: "Scrap", icon: Recycle, color: "#f59e0b" },
};
const TABS = [
  ["all", "All", Layers],
  ...Object.entries(TYPES).map(([k, v]) => [k, v.label, v.icon]),
];
const QUICK = [
  ["yesterday", "Yesterday", History, "bg-amber-500 hover:bg-amber-600"],
  ["today", "Today", Calendar, "bg-emerald-600 hover:bg-emerald-700"],
  ["week", "Last 7 Days", CalendarDays, "bg-sky-600 hover:bg-sky-700"],
  ["month", "This Month", CalendarRange, "bg-indigo-600 hover:bg-indigo-700"],
];
const INPUT =
  "border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-700 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-300 w-40";

const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const shift = (d, n) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const fmtMin = (m) =>
  m == null
    ? "—"
    : m >= 60
      ? `${Math.floor(m / 60)}h ${Math.round(m % 60)}m`
      : `${Math.round(m)}m`;
const stay = (r) =>
  (Date.now() + 19800000 - new Date(r.InTime).getTime()) / 60000;
const docState = (v) => {
  if (!v || !/^\d{4}-/.test(String(v))) return null;
  const d = String(v).slice(0, 10);
  return d < today() ? "expired" : d <= shift(today(), 15) ? "soon" : null;
};

const Kpi = ({ label, value, icon: Icon, tone }) => (
  <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex items-center gap-3">
    <div className={`p-2.5 rounded-lg ${tone}`}>
      <Icon className="w-5 h-5" />
    </div>
    <div>
      <p className="text-2xl font-bold font-mono text-slate-800 leading-none">
        {value}
      </p>
      <p className="text-[11px] text-slate-500 font-medium uppercase tracking-wide mt-1">
        {label}
      </p>
    </div>
  </div>
);
const Panel = ({ title, note, className = "", children }) => (
  <div
    className={`bg-white rounded-xl border border-slate-200 shadow-sm p-4 ${className}`}
  >
    <div className="flex items-baseline justify-between mb-3">
      <h2 className="text-sm font-bold text-slate-700">{title}</h2>
      <span className="text-[11px] text-slate-400">{note}</span>
    </div>
    {children}
  </div>
);

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const dayLabel = (d) => `${d.slice(8)} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
const chartOptions = (max, legend, xTitle, yTitle) => {
  const axis = (text) => ({
    display: true,
    text,
    color: "#64748b",
    font: { size: 11, weight: "bold" },
  });
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 220 },
    plugins: {
      legend: {
        display: legend,
        position: "top",
        labels: {
          font: { size: 11, weight: "bold" },
          boxWidth: 10,
          padding: 8,
          color: "#64748b",
        },
      },
      tooltip: {
        backgroundColor: "#0f172a",
        titleColor: "#94a3b8",
        bodyColor: "#f1f5f9",
        padding: 8,
        callbacks: {
          label: (c) =>
            `  ${c.dataset.label}: ${c.parsed.y?.toLocaleString() ?? ""}`,
        },
      },
    },
    scales: {
      y: {
        beginAtZero: true,
        max: max + Math.max(Math.ceil(max * 0.18), 2),
        title: axis(yTitle),
        border: { display: false },
        grid: { color: "rgba(0,0,0,0.05)" },
        ticks: {
          precision: 0,
          maxTicksLimit: 6,
          color: "#94a3b8",
          font: { size: 11, weight: "bold" },
        },
      },
      x: {
        title: axis(xTitle),
        border: { display: false },
        grid: { display: false },
        ticks: {
          color: "#94a3b8",
          maxRotation: 0,
          autoSkip: true,
          font: { size: 11, weight: "bold" },
        },
      },
    },
  };
};

// Card like HourlyWidget: header + table on the left + bar chart on the right; stacks on small screens
const ChartWidget = ({
  title,
  icon: Icon,
  labels,
  series,
  xTitle,
  yTitle,
  showTable = true,
}) => {
  const totals = labels.map((_, i) =>
    series.reduce((sum, x) => sum + (x.values[i] || 0), 0),
  );
  const total = totals.reduce((a, b) => a + b, 0);
  const active = totals.filter((n) => n > 0).length;
  const avg = active ? Math.round(total / active) : 0;
  const peakI = total ? totals.indexOf(Math.max(...totals)) : -1;
  const max = Math.max(
    0,
    ...series.flatMap((x) => x.values),
    series.length === 1 ? avg : 0,
  );
  const datasets = series.map((x) => ({
    label: x.name,
    data: x.values,
    backgroundColor: x.color,
    borderRadius: 3,
    order: 2,
  }));
  if (series.length === 1 && avg > 0) {
    datasets.push({
      label: `Avg (${avg})`,
      data: labels.map(() => avg),
      type: "line",
      borderColor: "rgba(234,88,12,0.85)",
      borderWidth: 1.5,
      borderDash: [5, 3],
      pointRadius: 0,
      fill: false,
      order: 1,
    });
  }
  const th =
    "px-2 py-1.5 text-center text-slate-400 font-bold border-b border-slate-100";
  return (
    <div className="flex flex-col h-full bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden md:h-95">
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-100">
        <div className="flex items-center gap-2">
          {Icon && <Icon className="w-4 h-4 text-slate-400" />}
          <span className="text-base font-bold text-slate-700">{title}</span>
        </div>
        <div className="flex items-center gap-2">
          {peakI >= 0 && (
            <span className="flex items-center gap-1 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full font-semibold">
              <Zap className="w-3 h-3" /> Peak {labels[peakI]} · {totals[peakI]}
            </span>
          )}
          {avg > 0 && (
            <span className="text-[11px] text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full font-semibold">
              Avg {avg}
            </span>
          )}
          <span className="font-mono text-xl font-extrabold text-slate-800">
            {total.toLocaleString()}
          </span>
        </div>
      </div>
      {total > 0 ? (
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          {showTable && (
            <div className="md:w-2/5 max-h-44 md:max-h-none flex flex-col border-b md:border-b-0 md:border-r border-slate-100 overflow-hidden">
              <div className="flex-1 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-50">
                    <tr>
                      <th className={th}>{xTitle.split(" ")[0]}</th>
                      {series.map((x) => (
                        <th key={x.name} className={th}>
                          {x.name}
                        </th>
                      ))}
                      {series.length > 1 && <th className={th}>Total</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {labels.map((l, i) => (
                      <tr
                        key={`${l}-${i}`}
                        className={`border-b border-slate-50 ${i === peakI ? "bg-amber-50" : ""}`}
                      >
                        <td className="px-2 py-1 text-center font-bold text-sky-600 whitespace-nowrap">
                          {l}
                          {i === peakI && (
                            <Zap className="inline w-3 h-3 ml-1 text-amber-500" />
                          )}
                        </td>
                        {series.map((x) => (
                          <td
                            key={x.name}
                            className="px-2 py-1 text-center font-mono font-bold text-slate-800"
                          >
                            {x.values[i].toLocaleString()}
                          </td>
                        ))}
                        {series.length > 1 && (
                          <td className="px-2 py-1 text-center font-mono text-slate-500">
                            {totals[i]}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="shrink-0 flex justify-between px-3 py-1.5 border-t border-slate-200 bg-slate-50 text-xs">
                <span className="font-bold text-slate-400 uppercase">
                  Total
                </span>
                <span className="font-mono font-bold text-slate-800">
                  {total.toLocaleString()}
                </span>
              </div>
            </div>
          )}
          <div className="flex-1 min-w-0 min-h-60 relative p-2">
            <Bar
              data={{ labels, datasets }}
              options={chartOptions(max, series.length > 1, xTitle, yTitle)}
            />
          </div>
        </div>
      ) : (
        <p className="flex-1 flex items-center justify-center text-sm text-slate-400 py-10">
          No data in this range.
        </p>
      )}
    </div>
  );
};

const VehicleDashboard = () => {
  const [range, setRange] = useState({
    key: "today",
    from: today(),
    to: today(),
  });
  const [fromIn, setFromIn] = useState(today());
  const [toIn, setToIn] = useState(today());
  const [tab, setTab] = useState("all");
  const [data, setData] = useState(null);
  const [inside, setInside] = useState([]);
  const [loading, setLoading] = useState(false);
  const [auto, setAuto] = useState(false);
  const [lastFetched, setLastFetched] = useState(null);
  const rangeRef = useRef(range);

  const fetchAll = useCallback(async (from, to) => {
    setLoading(true);
    try {
      const [d, o] = await Promise.all([
        axios.get(`${baseURL}vehicle/dashboard`, { params: { from, to } }),
        axios.get(`${baseURL}vehicle/overview`, { params: { date: today() } }),
      ]);
      setData(d.data.data);
      setInside(o.data.inside);
      setLastFetched(new Date());
    } catch {
      toast.error("Failed to fetch dashboard");
    } finally {
      setLoading(false);
    }
  }, []);

  const apply = (key, from, to) => {
    if (from > to) return toast.error("Start date must be before end date.");
    const r = { key, from, to };
    rangeRef.current = r;
    setRange(r);
    setFromIn(from);
    setToIn(to);
    fetchAll(from, to);
  };
  const quick = (key) => {
    const t = today();
    const map = {
      today: [t, t],
      yesterday: [shift(t, -1), shift(t, -1)],
      week: [shift(t, -6), t],
      month: [`${t.slice(0, 8)}01`, t],
    };
    apply(key, ...map[key]);
  };

  useEffect(() => {
    quick("today");
  }, []); // eslint-disable-line
  useEffect(() => {
    if (!auto) return;
    const timer = setInterval(
      () => fetchAll(rangeRef.current.from, rangeRef.current.to),
      60000,
    );
    return () => clearInterval(timer);
  }, [auto, fetchAll]);

  const view = useMemo(() => {
    const per = {},
      days = {},
      parties = {},
      hours = Array(24).fill(0);
    for (const t of Object.keys(TYPES)) {
      const a = (per[t] = {
        entries: 0,
        vin: 0,
        vout: 0,
        done: 0,
        mins: 0,
        net: 0,
        loadMin: 0,
        loadN: 0,
      });
      for (const r of data?.[t]?.daily || []) {
        a.entries += r.Entries;
        a.vin += r.VehiclesIn;
        a.vout += r.VehiclesOut;
        a.done += r.Completed;
        a.mins += r.Minutes || 0;
        a.net += r.NetWeight || 0;
        a.loadMin += r.LoadMin || 0;
        a.loadN += r.LoadCount || 0;
        const k = String(r.Dt).slice(0, 10);
        days[k] = { ...days[k], [t]: r.Entries };
      }
    }
    const types = tab === "all" ? Object.keys(TYPES) : [tab];
    for (const t of types) {
      (data?.[t]?.hourly || []).forEach((h) => {
        hours[h.Hr] += h.N;
      });
      (data?.[t]?.parties || []).forEach((p) => {
        parties[p.Name] = (parties[p.Name] || 0) + p.N;
      });
    }
    const sum = (key) => types.reduce((s, t) => s + per[t][key], 0);
    const rows = inside.filter((r) => tab === "all" || r.type === tab);
    const dayList = Object.keys(days)
      .sort()
      .map((k) => ({ day: k, parts: types.map((t) => [t, days[k][t] || 0]) }));
    const peak = Math.max(...hours);
    return {
      per,
      types,
      rows,
      hours,
      peak,
      peakHour: peak ? hours.indexOf(peak) : null,
      dayList,
      dayMax: Math.max(
        1,
        ...dayList.map((d) => d.parts.reduce((s, p) => s + p[1], 0)),
      ),
      topParties: Object.entries(parties)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5),
      vin: sum("vin"),
      vout: sum("vout"),
      net: sum("net"),
      avgStay: sum("done") ? sum("mins") / sum("done") : null,
      avgLoad:
        types.includes("loading") && per.loading.loadN
          ? per.loading.loadMin / per.loading.loadN
          : null,
      alerts: rows.filter(
        (r) => docState(r.PucDate) || docState(r.InsuranceDate),
      ).length,
    };
  }, [data, inside, tab]);

  const docCell = (v) => {
    const st = docState(v);
    return (
      <span
        className={
          st === "expired"
            ? "text-red-600 font-semibold"
            : st === "soon"
              ? "text-amber-600 font-semibold"
              : ""
        }
      >
        {v ? String(v).slice(0, 10) : "—"}
        {st === "expired" ? " (Expired)" : st === "soon" ? " (Due soon)" : ""}
      </span>
    );
  };

  const kpis = [
    {
      label: "Vehicles In",
      value: view.vin,
      icon: LogIn,
      tone: "bg-blue-50 text-blue-600",
    },
    {
      label: "Vehicles Out",
      value: view.vout,
      icon: LogOut,
      tone: "bg-purple-50 text-purple-600",
    },
    {
      label: "Inside Now",
      value: view.rows.length,
      icon: Warehouse,
      tone: "bg-emerald-50 text-emerald-600",
    },
    {
      label: "Avg Stay",
      value: fmtMin(view.avgStay),
      icon: Timer,
      tone: "bg-sky-50 text-sky-600",
    },
    {
      label: "Doc Alerts",
      value: view.alerts,
      icon: ShieldAlert,
      tone: view.alerts
        ? "bg-red-50 text-red-600"
        : "bg-slate-100 text-slate-500",
    },
    ...(view.types.includes("loading")
      ? [
          {
            label: "Avg Loading Time",
            value: fmtMin(view.avgLoad),
            icon: Truck,
            tone: "bg-indigo-50 text-indigo-600",
          },
        ]
      : []),
    ...(view.types.includes("scrap")
      ? [
          {
            label: "Scrap Net (Kg)",
            value: view.net.toLocaleString(),
            icon: Scale,
            tone: "bg-amber-50 text-amber-600",
          },
        ]
      : []),
  ];

  return (
    <div className="h-full flex flex-col bg-slate-100 overflow-hidden">
      <div className="shrink-0 z-20 bg-white border-b border-slate-200 px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2 shadow-sm">
        <div>
          <h1 className="text-lg font-bold text-slate-800 tracking-tight leading-tight">
            Vehicle Dashboard
          </h1>
          <p className="text-[11px] text-slate-400">
            Gate activity for{" "}
            {range.from === range.to
              ? range.from
              : `${range.from} to ${range.to}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {view.peakHour != null && (
            <span className="flex items-center gap-1 text-[11px] text-amber-700 bg-amber-50 border border-amber-100 px-2.5 py-1 rounded-full font-medium">
              <Zap className="w-3 h-3" /> Busiest {view.peakHour}:00 ·{" "}
              {view.peak} entries
            </span>
          )}
          <div className="flex flex-col items-center px-4 py-1.5 rounded-lg bg-blue-50 border border-blue-100 min-w-22">
            <span className="text-xl font-bold font-mono text-blue-700">
              {view.rows.length}
            </span>
            <span className="text-[10px] text-blue-500 font-medium uppercase tracking-wide">
              Inside Now
            </span>
          </div>
          {lastFetched && (
            <div className="flex flex-col items-center px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 min-w-20">
              <span className="text-[11px] font-mono text-slate-600 font-semibold">
                {lastFetched.toLocaleTimeString()}
              </span>
              <span className="text-[10px] text-slate-400 font-medium uppercase tracking-wide">
                Last Fetch
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto flex flex-col p-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 shrink-0 flex flex-wrap items-end gap-3">
          {[
            ["From", fromIn, setFromIn],
            ["To", toIn, setToIn],
          ].map(([l, v, set]) => (
            <div key={l} className="flex flex-col gap-1">
              <label className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest">
                {l}
              </label>
              <input
                type="date"
                value={v}
                onChange={(e) => set(e.target.value)}
                className={INPUT}
              />
            </div>
          ))}
          <div className="flex items-center gap-2 pb-0.5 flex-wrap">
            {QUICK.map(([key, label, Icon, color]) => (
              <button
                key={key}
                onClick={() => quick(key)}
                disabled={loading}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold text-white shadow-sm cursor-pointer disabled:opacity-50 ${color} ${range.key === key ? "ring-2 ring-offset-1 ring-slate-400" : ""}`}
              >
                <Icon className="w-4 h-4" /> {label}
              </button>
            ))}
            <button
              onClick={() => apply("custom", fromIn, toIn)}
              disabled={loading}
              className="flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm cursor-pointer disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Search className="w-4 h-4" />
              )}{" "}
              {loading ? "Loading…" : "Query"}
            </button>
          </div>
          <div className="w-px h-8 bg-slate-200 shrink-0" />
          <div className="flex gap-1 bg-slate-100 rounded-xl p-1">
            {TABS.map(([value, label, Icon]) => (
              <button
                key={value}
                onClick={() => setTab(value)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all ${tab === value ? "bg-blue-600 text-white shadow-sm" : "text-slate-500 hover:bg-white/70"}`}
              >
                <Icon className="w-3.5 h-3.5" /> {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 ml-auto">
            {auto && (
              <RefreshCw className="w-3.5 h-3.5 text-blue-600 animate-spin" />
            )}
            <span className="text-[11px] font-semibold text-slate-500">
              Auto refresh (1 min)
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={auto}
              onClick={() => setAuto((v) => !v)}
              className={`relative w-9 h-5 rounded-full transition-colors cursor-pointer ${auto ? "bg-blue-600" : "bg-slate-300"}`}
            >
              <span
                className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${auto ? "translate-x-4" : ""}`}
              />
            </button>
          </div>
        </div>

        <div
          className={`flex flex-col gap-3 ${loading ? "opacity-60 pointer-events-none" : ""}`}
        >
          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
            {kpis.map((k) => (
              <Kpi key={k.label} {...k} />
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <div className="lg:col-span-2">
              <ChartWidget
                title="Daily Entries"
                icon={CalendarDays}
                xTitle="Date"
                yTitle="Number of entries"
                labels={view.dayList.map((d) => dayLabel(d.day))}
                series={view.types.map((t) => ({
                  name: TYPES[t].label,
                  color: TYPES[t].color,
                  values: view.dayList.map(
                    (d) => d.parts.find((q) => q[0] === t)[1],
                  ),
                }))}
              />
            </div>
            <Panel title="Top Parties / Transport" note="by entries">
              {view.topParties.map(([name, n]) => (
                <div key={name} className="mb-2">
                  <div className="flex justify-between text-xs text-slate-600">
                    <span className="truncate">{name}</span>
                    <b>{n}</b>
                  </div>
                  <div className="h-2 bg-slate-100 rounded">
                    <div
                      className="h-2 bg-blue-500 rounded"
                      style={{ width: `${(n / view.topParties[0][1]) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
              {!view.topParties.length && (
                <p className="text-center text-sm text-slate-400 py-8">
                  No data.
                </p>
              )}
            </Panel>
          </div>

          <ChartWidget
            title="Arrivals by Hour"
            icon={Timer}
            xTitle="Hour of day"
            yTitle="Number of entries"
            labels={view.hours.map((_, h) => `${h}:00`)}
            series={[{ name: "Entries", color: "#0ea5e9", values: view.hours }]}
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <Panel title="Register Summary" note="selected date range">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-left text-slate-500">
                  <tr>
                    {[
                      "Register",
                      "Entries",
                      "Vehicles In",
                      "Vehicles Out",
                      "Completed",
                      "Avg Stay",
                    ].map((h) => (
                      <th key={h} className="p-2">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(TYPES).map(([t, v]) => (
                    <tr key={t} className="border-t border-slate-100">
                      <td
                        className="p-2 font-semibold"
                        style={{ color: v.color }}
                      >
                        {v.label}
                      </td>
                      <td className="p-2">{view.per[t].entries}</td>
                      <td className="p-2">{view.per[t].vin}</td>
                      <td className="p-2">{view.per[t].vout}</td>
                      <td className="p-2">{view.per[t].done}</td>
                      <td className="p-2">
                        {fmtMin(
                          view.per[t].done
                            ? view.per[t].mins / view.per[t].done
                            : null,
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
            <ChartWidget
              title="Vehicles In vs Out"
              icon={Warehouse}
              xTitle="Register"
              yTitle="Number of vehicles"
              labels={Object.values(TYPES).map((v) => v.label)}
              series={[
                {
                  name: "Vehicles In",
                  color: "#3b82f6",
                  values: Object.keys(TYPES).map((t) => view.per[t].vin),
                },
                {
                  name: "Vehicles Out",
                  color: "#8b5cf6",
                  values: Object.keys(TYPES).map((t) => view.per[t].vout),
                },
              ]}
            />
          </div>

          <Panel title="Vehicles Inside Now" note="live, newest first">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-left text-slate-500">
                  <tr>
                    {[
                      "Register",
                      "Vehicle No",
                      "Party / Transport",
                      "Driver",
                      "Mobile",
                      "In Time",
                      "Inside For",
                      "PUC",
                      "Insurance",
                    ].map((h) => (
                      <th key={h} className="p-2 whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {view.rows.map((r) => (
                    <tr
                      key={`${r.type}-${r.Id}`}
                      className="border-t border-slate-100"
                    >
                      <td
                        className="p-2 font-semibold"
                        style={{ color: TYPES[r.type].color }}
                      >
                        {TYPES[r.type].label}
                      </td>
                      <td className="p-2 font-semibold">{r.VehicleNo}</td>
                      <td className="p-2">{r.Party || "—"}</td>
                      <td className="p-2">{r.DriverName || "—"}</td>
                      <td className="p-2">{r.MobileNo || "—"}</td>
                      <td className="p-2 whitespace-nowrap">
                        {formatISODateString(r.InTime)}
                      </td>
                      <td
                        className={`p-2 whitespace-nowrap ${stay(r) > 480 ? "text-red-600 font-semibold" : ""}`}
                      >
                        {fmtMin(stay(r))}
                      </td>
                      <td className="p-2 whitespace-nowrap">
                        {docCell(r.PucDate)}
                      </td>
                      <td className="p-2 whitespace-nowrap">
                        {docCell(r.InsuranceDate)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!view.rows.length && (
                <p className="text-center text-sm text-slate-400 py-6">
                  No vehicles inside right now.
                </p>
              )}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
};

export default VehicleDashboard;
