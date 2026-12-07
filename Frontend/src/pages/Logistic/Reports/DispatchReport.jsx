import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import { baseURL } from "../../../assets/assets";
import DateTimePicker from "../../../components/ui/DateTimePicker";
import SelectField from "../../../components/ui/SelectField";
import ExportButton from "../../../components/ui/ExportButton";

import { X } from "lucide-react";
import {
  ReportPage,
  FilterCard,
  QueryButton,
  QuickRange,
  ReportContainer,
  SectionBar,
  SidePanel,
  CountPill,
  PanelLoader,
  EmptyRow,
  Spinner,
  tableCls,
  thCls,
  thSideCls,
  trCls,
  tdIndex,
  tdStrong,
  tdMono,
  tdText,
  tdDate,
} from "../../../components/ui/OverviewReportUI";

const DispatchReport = () => {
  const Status = [
    { label: "Completed", value: "completed" },
    { label: "Open", value: "open" },
  ];

  const [loading, setLoading] = useState(false);
  const [ydayLoading, setYdayLoading] = useState(false);
  const [todayLoading, setTodayLoading] = useState(false);
  const [monthLoading, setMonthLoading] = useState(false);
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [status, setStatus] = useState(Status[0]);
  const [page, setPage] = useState(1);
  const [limit] = useState(1000);
  const [hasMore, setHasMore] = useState(false);
  const [fgDispatchData, setFgDispatchData] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [selectedSessionID, setSelectedSessionID] = useState(null);
  const [searchTerm, setSearchTerm] = useState("");

  const observer = useRef();
  const lastRowRef = useCallback(
    (node) => {
      if (loading) return;
      if (observer.current) observer.current.disconnect();
      observer.current = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting && hasMore) setPage((p) => p + 1);
      });
      if (node) observer.current.observe(node);
    },
    [loading, hasMore]
  );

  const fetchFgDispatchData = async (pageNumber = 1) => {
    if (!startTime || !endTime || !status) {
      toast.error("Please select Time Range and Status.");
      return;
    }
    try {
      setLoading(true);
      if (pageNumber === 1) {
        setFgDispatchData([]);
        setTotalCount(0);
      }
      const res = await axios.get(`${baseURL}dispatch/fg-dispatch`, {
        params: {
          startDate: startTime,
          endDate: endTime,
          status: status.value,
          page: pageNumber,
          limit,
        },
      });
      if (res?.data?.success) {
        setFgDispatchData((prev) =>
          pageNumber === 1 ? res.data.data : [...prev, ...res.data.data]
        );
        if (pageNumber === 1) setTotalCount(res.data.totalCount);
        setHasMore(res.data.data.length === limit);
      }
    } catch {
      toast.error("Failed to fetch FG Dispatch data.");
    } finally {
      setLoading(false);
    }
  };

  const aggregateFgDispatchData = () => {
    const agg = {};
    fgDispatchData.forEach(({ Session_ID }) => {
      if (!Session_ID) return;
      if (!agg[Session_ID]) agg[Session_ID] = { count: 1 };
      else agg[Session_ID].count += 1;
    });
    return Object.entries(agg).map(([Session_ID, d]) => ({
      Session_ID,
      TotalCount: d.count,
    }));
  };

  useEffect(() => {
    if (page === 1) return;
    fetchFgDispatchData(page);
  }, [page]);

  const pad = (n) => String(n).padStart(2, "0");
  const fmt = (d) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

  const runQuickFilter = async (type) => {
    const now = new Date();
    const today8 = new Date(now);
    today8.setHours(8, 0, 0, 0);

    let start, end;
    if (type === "yday") {
      const y8 = new Date(today8);
      y8.setDate(y8.getDate() - 1);
      start = fmt(y8);
      end = fmt(today8);
    } else if (type === "tday") {
      start = fmt(today8);
      end = fmt(now);
    } else {
      const som = new Date(now.getFullYear(), now.getMonth(), 1, 8, 0, 0);
      start = fmt(som);
      end = fmt(now);
    }

    const setters = { yday: setYdayLoading, tday: setTodayLoading, mtd: setMonthLoading };
    try {
      setters[type](true);
      setFgDispatchData([]);
      setTotalCount(0);
      setSelectedSessionID(null);
      const res = await axios.get(`${baseURL}dispatch/quick-fg-dispatch`, {
        params: { startDate: start, endDate: end, status: status.value },
      });
      if (res?.data?.success) {
        setFgDispatchData(res.data.data);
        setTotalCount(res.data.totalCount);
      }
    } catch {
      toast.error(`Failed to fetch ${type.toUpperCase()} data.`);
    } finally {
      setters[type](false);
    }
  };

  const handleQuery = () => {
    setPage(1);
    setSelectedSessionID(null);
    fetchFgDispatchData(1);
  };

  // Default to Today's data on first load instead of sitting empty until a
  // quick filter is clicked.
  useEffect(() => {
    runQuickFilter("tday");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const anyLoading = ydayLoading || todayLoading || monthLoading;

  const sessionFilteredData = selectedSessionID
    ? fgDispatchData.filter((i) => i.Session_ID === selectedSessionID)
    : fgDispatchData;

  const filteredData = useMemo(() => {
    if (!searchTerm.trim()) return sessionFilteredData;
    const q = searchTerm.trim().toLowerCase();
    return sessionFilteredData.filter((item) =>
      [
        item.ModelName,
        item.FGSerialNo,
        item.AssetCode,
        item.Session_ID,
        item.AddedBy,
        item.Document_ID,
        item.ModelCode,
        item.Vehicle_No,
      ].some((v) => v?.toString().toLowerCase().includes(q))
    );
  }, [sessionFilteredData, searchTerm]);

  const aggregated = aggregateFgDispatchData();

  const loadingKey = ydayLoading
    ? "yday"
    : todayLoading
      ? "today"
      : monthLoading
        ? "mtd"
        : null;

  return (
    <ReportPage
      title="Dispatch Report"
      subtitle="FG dispatch tracking by session"
      stats={[
        { label: "Total Records", value: totalCount, color: "blue" },
        {
          label: "Sessions",
          value: aggregated.length,
          color: "emerald",
          hidden: aggregated.length === 0,
        },
      ]}
    >
      <FilterCard>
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
        <div className="min-w-40 flex-1">
          <SelectField
            label="Status"
            options={Status}
            value={status.value}
            onChange={(e) => {
              const selected = Status.find((s) => s.value === e.target.value);
              setStatus(selected);
            }}
          />
        </div>
        <div className="flex items-center gap-2 pb-0.5 flex-wrap">
          <QueryButton onClick={handleQuery} loading={loading} />
          <QuickRange
            loadingKey={loadingKey}
            disabled={anyLoading}
            onPick={(k) => runQuickFilter(k === "today" ? "tday" : k)}
          />
        </div>
      </FilterCard>

      <ReportContainer
        title={`Dispatch Overview · ${status.label}`}
        right={
          <span className="text-[11px] text-slate-400">
            {selectedSessionID || searchTerm
              ? `${filteredData.length} of ${fgDispatchData.length} records`
              : `${fgDispatchData.length} records`}
          </span>
        }
      >
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* LEFT PANEL — DISPATCH RECORDS */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
            <SectionBar
              title="Dispatch Records"
              right={
                <>
                  <div className="relative">
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Filter loaded rows…"
                      className="w-56 pl-3 pr-7 py-1 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-400"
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
                  {fgDispatchData.length > 0 && (
                    <ExportButton
                      data={fgDispatchData}
                      filename="Dispatch_Records"
                    />
                  )}
                </>
              }
            />
            <div className="flex-1 min-h-0 min-w-0 overflow-auto">
              {anyLoading && fgDispatchData.length === 0 ? (
                <PanelLoader />
              ) : (
                <table className={tableCls}>
                  <thead>
                    <tr className="bg-slate-100">
                      {[
                        "Sr. No.",
                        "Model Name",
                        "FG Serial No.",
                        "Asset Code",
                        "Session ID",
                        "Added On",
                        "Added By",
                        "Document ID",
                        "Model Code",
                        "Dock No.",
                        "Vehicle No.",
                      ].map((h) => (
                        <th key={h} className={thCls}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredData.length > 0 ? (
                      filteredData.map((item, index) => {
                        const isLast = index === filteredData.length - 1;
                        return (
                          <tr
                            key={index}
                            ref={isLast ? lastRowRef : null}
                            className={trCls}
                          >
                            <td className={tdIndex}>{index + 1}</td>
                            <td className={tdStrong}>{item.ModelName}</td>
                            <td className={tdMono}>{item.FGSerialNo}</td>
                            <td className={tdText}>{item.AssetCode}</td>
                            <td
                              className={`${tdMono} ${
                                selectedSessionID === item.Session_ID
                                  ? "text-blue-700 font-semibold"
                                  : ""
                              }`}
                            >
                              {item.Session_ID}
                            </td>
                            <td className={tdDate}>
                              {item.AddedOn?.replace("T", " ").replace("Z", "")}
                            </td>
                            <td className={tdText}>{item.AddedBy}</td>
                            <td className={tdMono}>{item.Document_ID}</td>
                            <td className={tdText}>{item.ModelCode}</td>
                            <td className={tdText}>{item.DockNo}</td>
                            <td className={tdText}>{item.Vehicle_No}</td>
                          </tr>
                        );
                      })
                    ) : !loading ? (
                      <EmptyRow
                        colSpan={11}
                        message={
                          fgDispatchData.length > 0
                            ? "No records match the current filter."
                            : "No data found. Apply filters and click Query."
                        }
                      />
                    ) : null}
                  </tbody>
                </table>
              )}
              {loading && (
                <div className="flex items-center justify-center py-4 gap-2 text-blue-600 text-xs border-t border-slate-100">
                  <Spinner cls="w-4 h-4" />
                  Loading records…
                </div>
              )}
            </div>
          </div>

          {/* RIGHT PANEL — SESSION SUMMARY */}
          <SidePanel
            title="Session-wise Summary"
            width="w-80"
            right={
              aggregated.length > 0 && (
                <ExportButton
                  fetchData={aggregateFgDispatchData}
                  filename="Dispatch_Report"
                />
              )
            }
            footer={
              aggregated.length > 0 && "Tap a row to filter · tap again to clear"
            }
          >
            {(loading || anyLoading) && aggregated.length === 0 ? (
              <PanelLoader text="Calculating…" />
            ) : aggregated.length === 0 ? (
              <p className="text-center text-slate-400 text-xs py-10">
                No summary yet.
              </p>
            ) : (
              <table className={tableCls}>
                <thead>
                  <tr>
                    <th className={`${thSideCls} text-left`}>Session ID</th>
                    <th className={`${thSideCls} text-right`}>Qty</th>
                  </tr>
                </thead>
                <tbody>
                  {aggregated.map((item, index) => {
                    const isSelected = selectedSessionID === item.Session_ID;
                    return (
                      <tr
                        key={index}
                        onClick={() =>
                          setSelectedSessionID(
                            isSelected ? null : item.Session_ID,
                          )
                        }
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-blue-100"
                            : "hover:bg-white even:bg-white/60"
                        }`}
                      >
                        <td className="px-3 py-2 border-b border-slate-100 font-mono font-medium text-slate-700 whitespace-nowrap">
                          {item.Session_ID}
                        </td>
                        <td className="px-3 py-2 border-b border-slate-100 text-right">
                          <CountPill active={isSelected}>
                            {item.TotalCount}
                          </CountPill>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </SidePanel>
        </div>
      </ReportContainer>
    </ReportPage>
  );
};

export default DispatchReport;
