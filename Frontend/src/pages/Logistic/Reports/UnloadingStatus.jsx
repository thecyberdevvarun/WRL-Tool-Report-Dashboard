import { useEffect, useState, useMemo } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import { CheckCircle2, Search, X, XCircle } from "lucide-react";
import ExportButton from "../../../components/ui/ExportButton";
import DateTimePicker from "../../../components/ui/DateTimePicker";
import SelectField from "../../../components/ui/SelectField";
import { baseURL } from "../../../assets/assets";
import {
  ReportPage,
  FilterCard,
  QueryButton,
  QuickRange,
  ReportContainer,
  SectionBar,
  CountPill,
  ToggleGroup,
  EmptyRow,
  PanelLoader,
  tableCls,
  thCls,
  trCls,
  tdText,
  tdMono,
  tdStrong,
  tdIndex,
  tdDate,
} from "../../../components/ui/OverviewReportUI";

// ── helpers ───────────────────────────────────────────────────────────────────
const pad = (n) => (n < 10 ? "0" + n : n);
const fmt = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

const fmtDisplay = (v) =>
  v ? String(v).replace("T", " ").replace("Z", "").slice(0, 16) : "—";

// SQL returns 'SCANNED' or 'NOT SCANNED' (with space)
const SCANNED = "SCANNED";

const SCAN_OPTIONS = [
  { label: "All", value: "all" },
  { label: "Label Printed", value: "label" },
  { label: "Auto Scanned", value: "auto" },
  { label: "Unloading Scanned", value: "unloading" },
  { label: "Missing Label", value: "missing_label" },
  { label: "Missing Auto Scan", value: "missing_auto" },
  { label: "Missing Unloading", value: "missing_unloading" },
];

const SUMMARY_GROUP_OPTIONS = [
  { label: "Vehicle No", value: "Vehicle_No" },
  { label: "Dock No", value: "DockNo" },
  { label: "Material Name", value: "MaterialName" },
  { label: "FG Label Printing", value: "FG_LabelPrinting" },
  { label: "FG Auto Scan", value: "FG_Auto_Scan" },
  { label: "Session ID", value: "Session_ID" },
];

const VIEW_OPTIONS = [
  { label: "Detail View", value: "table" },
  { label: "Summary", value: "summary" },
  { label: "By Vehicle", value: "vehicle" },
];

const DETAIL_HEADERS = [
  "Sr. No.",
  "FG Serial No",
  "Material Name",
  "Doc No",
  "Label Print",
  "Label Date",
  "Auto Scan",
  "Auto Scan Date",
  "Unloading",
  "Unloading Date",
  "Session ID",
  "Vehicle No",
  "Dock No",
  "Vehicle Entry",
];

const VEHICLE_HEADERS = [
  "Sr. No.",
  "Vehicle No",
  "Session ID",
  "Dock",
  "Entry Time",
  "Units Unloaded",
  "Label Printed",
  "Auto Scanned",
  "Label %",
  "Auto %",
];

// ── Sub-components ────────────────────────────────────────────────────────────
const ScanBadge = ({ status }) => {
  const ok = status === SCANNED;
  return (
    <span
      className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
        ok
          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
          : "bg-red-50 text-red-600 border-red-200"
      }`}
    >
      {ok ? (
        <CheckCircle2 className="w-3 h-3" />
      ) : (
        <XCircle className="w-3 h-3" />
      )}
      {ok ? "Scanned" : "Not Scanned"}
    </span>
  );
};

const PctBar = ({ pct, barCls }) => (
  <div className="flex items-center gap-2 min-w-28">
    <div className="flex-1 bg-slate-100 rounded-full h-1.5">
      <div
        className={`h-1.5 rounded-full ${barCls}`}
        style={{ width: `${pct}%` }}
      />
    </div>
    <span
      className={`text-[11px] font-semibold w-9 text-right ${pct < 80 ? "text-red-500" : "text-emerald-600"}`}
    >
      {pct}%
    </span>
  </div>
);

// ── Main Component ────────────────────────────────────────────────────────────
const UnloadingStatus = () => {
  const [loading, setLoading] = useState(false);
  const [ydayLoading, setYdayLoading] = useState(false);
  const [todayLoading, setTodayLoading] = useState(false);
  const [monthLoading, setMonthLoading] = useState(false);

  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [data, setData] = useState([]);
  const [scanFilter, setScanFilter] = useState(SCAN_OPTIONS[0]);
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [activeTab, setActiveTab] = useState("table");
  const [groupBy, setGroupBy] = useState(SUMMARY_GROUP_OPTIONS[0]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchTerm), 300);
    return () => clearTimeout(t);
  }, [searchTerm]);

  // ── fetch ──────────────────────────────────────────────────────────────────
  const fetchData = async (startDate, endDate, loaderFn) => {
    loaderFn(true);
    setData([]);
    try {
      const res = await axios.get(`${baseURL}dispatch/fg-dispatch-report`, {
        params: { startDate, endDate },
      });
      if (res?.data?.success) setData(res.data.data);
    } catch {
      toast.error("Failed to fetch FG Dispatch Report.");
    } finally {
      loaderFn(false);
    }
  };

  const handleQuery = () => {
    if (!startTime || !endTime)
      return toast.error("Please select Start and End time.");
    fetchData(startTime, endTime, setLoading);
  };

  const handleYesterday = () => {
    const now = new Date();
    const t8 = new Date(now);
    t8.setHours(8, 0, 0, 0);
    const y8 = new Date(t8);
    y8.setDate(t8.getDate() - 1);
    fetchData(fmt(y8), fmt(t8), setYdayLoading);
  };

  const handleToday = () => {
    const now = new Date();
    const t8 = new Date(now);
    t8.setHours(8, 0, 0, 0);
    fetchData(fmt(t8), fmt(now), setTodayLoading);
  };

  const handleMTD = () => {
    const now = new Date();
    const s = new Date(now.getFullYear(), now.getMonth(), 1, 8, 0, 0);
    fetchData(fmt(s), fmt(now), setMonthLoading);
  };

  const handleQuick = (key) => {
    if (key === "yday") handleYesterday();
    else if (key === "today") handleToday();
    else if (key === "mtd") handleMTD();
  };

  const handleClear = () => {
    setStartTime("");
    setEndTime("");
    setData([]);
    setScanFilter(SCAN_OPTIONS[0]);
    setSearchTerm("");
    setGroupBy(SUMMARY_GROUP_OPTIONS[0]);
  };

  // Default to Today's data on first load instead of sitting empty until a
  // quick filter is clicked.
  useEffect(() => {
    handleToday();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── derived stats ──────────────────────────────────────────────────────────
  const stats = useMemo(() => {
    const total = data.length;
    const labelScanned = data.filter(
      (r) => r.FG_LabelPrinting === SCANNED,
    ).length;
    const autoScanned = data.filter((r) => r.FG_Auto_Scan === SCANNED).length;
    const vehicles = new Set(data.map((r) => r.Vehicle_No).filter(Boolean))
      .size;
    const docks = new Set(data.map((r) => r.DockNo).filter(Boolean)).size;
    const sessions = new Set(data.map((r) => r.Session_ID).filter(Boolean))
      .size;
    return { total, labelScanned, autoScanned, vehicles, docks, sessions };
  }, [data]);

  // ── filter ─────────────────────────────────────────────────────────────────
  const filteredData = useMemo(() => {
    let d = data;
    if (scanFilter.value === "label")
      d = d.filter((r) => r.FG_LabelPrinting === SCANNED);
    else if (scanFilter.value === "auto")
      d = d.filter((r) => r.FG_Auto_Scan === SCANNED);
    else if (scanFilter.value === "unloading")
      d = d.filter((r) => r.FG_Unloading === SCANNED);
    else if (scanFilter.value === "missing_label")
      d = d.filter((r) => r.FG_LabelPrinting !== SCANNED);
    else if (scanFilter.value === "missing_auto")
      d = d.filter((r) => r.FG_Auto_Scan !== SCANNED);
    else if (scanFilter.value === "missing_unloading")
      d = d.filter((r) => r.FG_Unloading !== SCANNED);

    if (debouncedSearch) {
      const s = debouncedSearch.toLowerCase();
      d = d.filter((r) =>
        [
          r.FGSerialNo,
          r.MaterialName,
          r.Vehicle_No,
          r.DocNo,
          r.Session_ID,
        ].some((v) => v?.toString().toLowerCase().includes(s)),
      );
    }
    return d;
  }, [data, scanFilter, debouncedSearch]);

  // ── grouped summary ────────────────────────────────────────────────────────
  const groupedData = useMemo(() => {
    if (!data.length) return [];
    const map = data.reduce((acc, item) => {
      const key = item[groupBy.value] ?? "Unknown";
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});
    return Object.entries(map)
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => b.count - a.count);
  }, [data, groupBy]);

  // ── vehicle summary ────────────────────────────────────────────────────────
  const vehicleRows = useMemo(() => {
    const vehicleMap = {};
    data.forEach((r) => {
      const v = r.Vehicle_No || "Unknown";
      if (!vehicleMap[v])
        vehicleMap[v] = {
          Vehicle_No: v,
          Session_ID: r.Session_ID,
          DockNo: r.DockNo,
          Vehicle_Entry_Time: r.Vehicle_Entry_Time,
          total: 0,
          labelOk: 0,
          autoOk: 0,
        };
      vehicleMap[v].total++;
      if (r.FG_LabelPrinting === SCANNED) vehicleMap[v].labelOk++;
      if (r.FG_Auto_Scan === SCANNED) vehicleMap[v].autoOk++;
    });
    return Object.values(vehicleMap).sort((a, b) => b.total - a.total);
  }, [data]);

  const anyLoading = loading || ydayLoading || todayLoading || monthLoading;
  const quickKey = ydayLoading
    ? "yday"
    : todayLoading
      ? "today"
      : monthLoading
        ? "mtd"
        : null;

  const vehicleBadge = (v) =>
    v ? (
      <span className="inline-block text-[11px] bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-md font-medium">
        {v}
      </span>
    ) : (
      "—"
    );

  const dockBadge = (d) =>
    d != null ? (
      <span className="inline-block px-2 py-0.5 rounded-md font-semibold text-[11px] bg-violet-50 text-violet-600 border border-violet-200">
        D{d}
      </span>
    ) : (
      "—"
    );

  return (
    <ReportPage
      title="Unloading Status"
      subtitle="Dispatch · FG Tracking"
      stats={[
        { label: "Total Unloaded", value: stats.total, color: "blue" },
        { label: "Label Printed", value: stats.labelScanned, color: "emerald" },
        { label: "Auto Scanned", value: stats.autoScanned, color: "indigo" },
        { label: "Vehicles", value: stats.vehicles, color: "amber" },
      ]}
    >
      {/* ── Filters ── */}
      <FilterCard>
        <div className="min-w-50">
          <DateTimePicker
            label="Start Time"
            name="startTime"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
          />
        </div>
        <div className="min-w-50">
          <DateTimePicker
            label="End Time"
            name="endTime"
            value={endTime}
            onChange={(e) => setEndTime(e.target.value)}
          />
        </div>
        <div className="min-w-50">
          <SelectField
            label="Scan Status"
            options={SCAN_OPTIONS}
            value={scanFilter.value}
            onChange={(e) =>
              setScanFilter(
                SCAN_OPTIONS.find((o) => o.value === e.target.value),
              )
            }
          />
        </div>
        <QueryButton
          onClick={handleQuery}
          loading={loading}
          disabled={anyLoading}
        />
        <QuickRange
          onPick={handleQuick}
          loadingKey={quickKey}
          disabled={anyLoading}
        />
        <button
          onClick={handleClear}
          className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold border border-slate-300 bg-white text-slate-600 hover:border-red-300 hover:text-red-600 transition-all cursor-pointer"
        >
          <X className="w-4 h-4" /> Clear
        </button>
      </FilterCard>

      {/* ── Report ── */}
      <ReportContainer>
        <SectionBar
          title={
            <ToggleGroup
              options={VIEW_OPTIONS}
              value={activeTab}
              onChange={setActiveTab}
            />
          }
          right={
            activeTab === "table" ? (
              <>
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Serial, Material, Vehicle, Doc…"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-64 pl-8 pr-7 py-1.5 text-xs bg-white border border-slate-300 rounded-lg normal-case focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                  />
                  {searchTerm && (
                    <button
                      onClick={() => setSearchTerm("")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <CountPill>
                  {filteredData.length} of {stats.total}
                </CountPill>
                <ExportButton
                  data={filteredData}
                  filename="fg_dispatch_report"
                />
              </>
            ) : activeTab === "summary" ? (
              <>
                <CountPill>{groupedData.length} groups</CountPill>
                <ExportButton
                  data={groupedData}
                  filename="fg_dispatch_summary"
                />
              </>
            ) : (
              <CountPill>{vehicleRows.length} vehicles</CountPill>
            )
          }
        />

        {/* ── Detail ── */}
        {activeTab === "table" && (
          <div className="flex-1 min-h-0 overflow-auto">
            {anyLoading ? (
              <PanelLoader text="Loading records…" />
            ) : (
              <table className={tableCls}>
                <thead>
                  <tr>
                    {DETAIL_HEADERS.map((h) => (
                      <th key={h} className={thCls}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredData.length === 0 ? (
                    <EmptyRow colSpan={DETAIL_HEADERS.length} />
                  ) : (
                    filteredData.map((row, i) => (
                      <tr key={i} className={trCls}>
                        <td className={tdIndex}>{i + 1}</td>
                        <td className={tdMono}>{row.FGSerialNo}</td>
                        <td
                          className={`${tdStrong} max-w-50 truncate`}
                          title={row.MaterialName}
                        >
                          {row.MaterialName}
                        </td>
                        <td className={tdMono}>{row.DocNo}</td>
                        <td className={tdText}>
                          <ScanBadge status={row.FG_LabelPrinting} />
                        </td>
                        <td className={tdDate}>
                          {fmtDisplay(row.FG_LabelPrinting_Date)}
                        </td>
                        <td className={tdText}>
                          <ScanBadge status={row.FG_Auto_Scan} />
                        </td>
                        <td className={tdDate}>
                          {fmtDisplay(row.FG_Auto_Scan_Date)}
                        </td>
                        {/* FG_Unloading is always 'SCANNED' per the SQL */}
                        <td className={tdText}>
                          <ScanBadge status={row.FG_Unloading} />
                        </td>
                        <td className={tdDate}>
                          {fmtDisplay(row.FG_Unloading_Date)}
                        </td>
                        <td className={tdMono}>{row.Session_ID || "—"}</td>
                        <td className={tdText}>
                          {vehicleBadge(row.Vehicle_No)}
                        </td>
                        <td className={tdText}>{dockBadge(row.DockNo)}</td>
                        <td className={tdDate}>
                          {fmtDisplay(row.Vehicle_Entry_Time)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* ── Summary ── */}
        {activeTab === "summary" && (
          <>
            <div className="flex items-center gap-3 px-4 py-2.5 border-b border-slate-200 shrink-0 flex-wrap">
              <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-widest">
                Group By
              </span>
              <ToggleGroup
                options={SUMMARY_GROUP_OPTIONS}
                value={groupBy.value}
                onChange={(v) =>
                  setGroupBy(SUMMARY_GROUP_OPTIONS.find((o) => o.value === v))
                }
              />
            </div>
            <div className="flex-1 min-h-0 overflow-auto">
              {anyLoading ? (
                <PanelLoader />
              ) : (
                <table className={tableCls}>
                  <thead>
                    <tr>
                      <th className={`${thCls} w-16`}>Sr. No.</th>
                      <th className={thCls}>{groupBy.label}</th>
                      <th className={`${thCls} text-right`}>Count</th>
                      <th className={`${thCls} text-right`}>Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupedData.length === 0 ? (
                      <EmptyRow colSpan={4} message="No data to group" />
                    ) : (
                      groupedData.map((item, i) => {
                        const pct = stats.total
                          ? Math.round((item.count / stats.total) * 100)
                          : 0;
                        return (
                          <tr key={i} className={trCls}>
                            <td className={tdIndex}>{i + 1}</td>
                            <td className={tdStrong}>
                              <div className="flex items-center gap-2">
                                <div
                                  className="h-1.5 rounded-full bg-blue-400 shrink-0"
                                  style={{
                                    width: `${Math.max(pct, 4)}px`,
                                    minWidth: "4px",
                                    maxWidth: "100px",
                                  }}
                                />
                                <span
                                  className="truncate max-w-80"
                                  title={item.key}
                                >
                                  {item.key}
                                </span>
                              </div>
                            </td>
                            <td className={`${tdText} text-right`}>
                              <CountPill>{item.count}</CountPill>
                            </td>
                            <td className={`${tdText} text-right`}>{pct}%</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}

        {/* ── By Vehicle ── */}
        {activeTab === "vehicle" && (
          <div className="flex-1 min-h-0 overflow-auto">
            {anyLoading ? (
              <PanelLoader />
            ) : (
              <table className={tableCls}>
                <thead>
                  <tr>
                    {VEHICLE_HEADERS.map((h) => (
                      <th key={h} className={thCls}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {vehicleRows.length === 0 ? (
                    <EmptyRow
                      colSpan={VEHICLE_HEADERS.length}
                      message="No data loaded"
                    />
                  ) : (
                    vehicleRows.map((r, i) => (
                      <tr key={i} className={trCls}>
                        <td className={tdIndex}>{i + 1}</td>
                        <td className={tdText}>{vehicleBadge(r.Vehicle_No)}</td>
                        <td className={tdMono}>{r.Session_ID || "—"}</td>
                        <td className={tdText}>{dockBadge(r.DockNo)}</td>
                        <td className={tdDate}>
                          {fmtDisplay(r.Vehicle_Entry_Time)}
                        </td>
                        <td className={`${tdText} text-center`}>
                          <CountPill active>{r.total}</CountPill>
                        </td>
                        <td
                          className={`${tdText} text-center text-emerald-600 font-medium`}
                        >
                          {r.labelOk}
                        </td>
                        <td
                          className={`${tdText} text-center text-indigo-600 font-medium`}
                        >
                          {r.autoOk}
                        </td>
                        <td className={tdText}>
                          <PctBar
                            pct={Math.round((r.labelOk / r.total) * 100)}
                            barCls="bg-blue-400"
                          />
                        </td>
                        <td className={tdText}>
                          <PctBar
                            pct={Math.round((r.autoOk / r.total) * 100)}
                            barCls="bg-emerald-400"
                          />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        )}
      </ReportContainer>
    </ReportPage>
  );
};

export default UnloadingStatus;
