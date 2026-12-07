import { useEffect, useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import { baseURL } from "../../../assets/assets";
import DateTimePicker from "../../../components/ui/DateTimePicker";

import {
  ReportPage,
  FilterCard,
  QueryButton,
  QuickRange,
  ReportContainer,
  SectionBar,
  SidePanel,
  ToggleGroup,
  PanelLoader,
  EmptyRow,
  tableCls,
  thCls,
  thSideCls,
  trCls,
  tdMono,
  tdText,
} from "../../../components/ui/OverviewReportUI";

// ─── Report type config ─────────────────────────────────────────────────────
// All three "detail" endpoints return the same shape (Hour Number / Time Hour /
// Count), so they share one table. The summary endpoints differ in columns.
const REPORT_TYPES = [
  {
    value: "vehicleUph",
    label: "Vehicle Loading UPH",
    detailEndpoint: "dispatch/vehicle-uph",
    summaryEndpoint: "dispatch/vehicle-summary",
    summaryColumns: [
      { header: "Hour Number", key: "HOUR_NUMBER" },
      { header: "Time Hour", key: "TIMEHOUR" },
      { header: "Session ID", key: "session_ID" },
      { header: "Model Count", key: "Model_Count" },
    ],
  },
  {
    value: "modelUph",
    label: "Model UPH",
    detailEndpoint: "dispatch/model-count",
    summaryEndpoint: "dispatch/model-summary",
    summaryColumns: [
      { header: "Time Hour", key: "TIMEHOUR" },
      { header: "Model Name", key: "ModelName" },
      { header: "Count", key: "COUNT" },
    ],
  },
  {
    value: "categoryUph",
    label: "Category UPH",
    detailEndpoint: "dispatch/category-model-count",
    summaryEndpoint: "dispatch/category-summary",
    summaryColumns: [
      { header: "Model Name", key: "ModelName" },
      { header: "Count", key: "COUNT" },
    ],
  },
];

// ─── Detail table (shared shape across all report types) ───────────────────
const DetailTable = ({ data }) => (
  <table className={tableCls}>
    <thead>
      <tr>
        {["Hour Number", "Time Hour", "Count"].map((h) => (
          <th key={h} className={thCls}>
            {h}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      {data.length > 0 ? (
        data.map((row, index) => (
          <tr key={index} className={trCls}>
            <td className={tdMono}>{row.HOUR_NUMBER}</td>
            <td className={tdMono}>{row.TIMEHOUR}</td>
            <td className={`${tdMono} font-bold`}>{row.COUNT}</td>
          </tr>
        ))
      ) : (
        <EmptyRow
          colSpan={3}
          message="No data found. Select a time range and report type, then click Query."
        />
      )}
    </tbody>
  </table>
);

// ─── Summary table (columns driven by the active report type) ──────────────
const SummaryTable = ({ data, columns }) =>
  data.length === 0 ? (
    <p className="text-center text-slate-400 text-xs py-10">No summary yet.</p>
  ) : (
    <table className={tableCls}>
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c.key} className={thSideCls}>
              {c.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {data.map((row, index) => (
          <tr key={index} className={trCls}>
            {columns.map((c) => (
              <td key={c.key} className={tdText}>
                {row[c.key]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );

const pad = (n) => (n < 10 ? "0" + n : n);
const fmt = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

const DispatchPerformanceReport = () => {
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [loading, setLoading] = useState(false);
  const [ydayLoading, setYdayLoading] = useState(false);
  const [todayLoading, setTodayLoading] = useState(false);
  const [monthLoading, setMonthLoading] = useState(false);
  const [dispatchType, setDispatchType] = useState(REPORT_TYPES[0].value);
  const [dispatchData, setDispatchData] = useState([]);
  const [dispatchSummaryData, setDispatchSummaryData] = useState([]);

  const activeReport = REPORT_TYPES.find((r) => r.value === dispatchType);

  const runQuery = async (startDate, endDate, loaderFn) => {
    loaderFn(true);
    setDispatchData([]);
    setDispatchSummaryData([]);
    try {
      const params = { startDate, endDate };
      const [res, summRes] = await Promise.all([
        axios.get(`${baseURL}${activeReport.detailEndpoint}`, { params }),
        axios.get(`${baseURL}${activeReport.summaryEndpoint}`, { params }),
      ]);
      setDispatchData(res?.data?.data || []);
      setDispatchSummaryData(summRes?.data?.data || []);
    } catch (error) {
      console.error("Failed to fetch Dispatch Performance Report:", error);
      toast.error(
        "Failed to fetch Dispatch Performance Report data. Please try again.",
      );
    } finally {
      loaderFn(false);
    }
  };

  const handleQuery = () => {
    if (!startTime || !endTime) {
      toast.error("Please select Time Range.");
      return;
    }
    runQuery(startTime, endTime, setLoading);
  };

  const runQuickFilter = (type) => {
    const now = new Date();
    const today8 = new Date(now);
    today8.setHours(8, 0, 0, 0);

    let start, end, loaderFn;
    if (type === "yday") {
      const y8 = new Date(today8);
      y8.setDate(y8.getDate() - 1);
      start = fmt(y8);
      end = fmt(today8);
      loaderFn = setYdayLoading;
    } else if (type === "tday") {
      start = fmt(today8);
      end = fmt(now);
      loaderFn = setTodayLoading;
    } else {
      const som = new Date(now.getFullYear(), now.getMonth(), 1, 8, 0, 0);
      start = fmt(som);
      end = fmt(now);
      loaderFn = setMonthLoading;
    }
    runQuery(start, end, loaderFn);
  };

  useEffect(() => {
    setDispatchData([]);
    setDispatchSummaryData([]);
  }, [dispatchType]);

  // Default to Today's data on first load instead of sitting empty until a
  // quick filter is clicked.
  useEffect(() => {
    runQuickFilter("tday");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const anyLoading = ydayLoading || todayLoading || monthLoading;
  const loadingKey = ydayLoading
    ? "yday"
    : todayLoading
      ? "today"
      : monthLoading
        ? "mtd"
        : null;

  return (
    <ReportPage
      title="Dispatch Performance Report"
      subtitle="Units-per-hour throughput by vehicle, model, or category"
      stats={[
        { label: "Hourly Rows", value: dispatchData.length, color: "blue" },
        {
          label: "Summary Rows",
          value: dispatchSummaryData.length,
          color: "emerald",
          hidden: dispatchSummaryData.length === 0,
        },
      ]}
    >
      <FilterCard
        extra={
          <ToggleGroup
            options={REPORT_TYPES}
            value={dispatchType}
            onChange={setDispatchType}
          />
        }
      >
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
          <QueryButton onClick={handleQuery} loading={loading} />
          <QuickRange
            loadingKey={loadingKey}
            disabled={anyLoading || loading}
            onPick={(k) => runQuickFilter(k === "today" ? "tday" : k)}
          />
        </div>
      </FilterCard>

      <ReportContainer
        title={activeReport.label}
        right={
          <span className="text-[11px] text-slate-400">
            {dispatchData.length} records
          </span>
        }
      >
        <div className="flex-1 flex min-h-0 overflow-hidden">
          <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
            <SectionBar title="Hourly Details" />
            <div className="flex-1 min-h-0 min-w-0 overflow-auto">
              {loading || anyLoading ? (
                <PanelLoader />
              ) : (
                <DetailTable data={dispatchData} />
              )}
            </div>
          </div>

          {/* Summary panel width scales with its column count so long
              Session IDs (Vehicle UPH) are not clipped */}
          <SidePanel
            title="Summary"
            width={
              activeReport.summaryColumns.length >= 4
                ? "w-115"
                : activeReport.summaryColumns.length === 3
                  ? "w-105"
                  : "w-72"
            }
          >
            {loading || anyLoading ? (
              <PanelLoader text="Calculating…" />
            ) : (
              <SummaryTable
                data={dispatchSummaryData}
                columns={activeReport.summaryColumns}
              />
            )}
          </SidePanel>
        </div>
      </ReportContainer>
    </ReportPage>
  );
};

export default DispatchPerformanceReport;
