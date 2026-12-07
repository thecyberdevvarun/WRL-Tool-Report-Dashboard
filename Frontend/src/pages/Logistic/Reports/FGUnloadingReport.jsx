import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import { baseURL } from "../../../assets/assets";
import DateTimePicker from "../../../components/ui/DateTimePicker";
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

const FGUnloadingReport = () => {
  const [loading, setLoading] = useState(false);
  const [ydayLoading, setYdayLoading] = useState(false);
  const [todayLoading, setTodayLoading] = useState(false);
  const [monthLoading, setMonthLoading] = useState(false);
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [fgUnloadingData, setFgUnloadingData] = useState([]);
  const [page, setPage] = useState(1);
  const [limit] = useState(1000);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [selectedModelName, setSelectedModelName] = useState(null);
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

  const fetchFgUnloadingData = async (pageNumber = 1) => {
    if (!startTime || !endTime) {
      toast.error("Please select a time range.");
      return;
    }
    try {
      setLoading(true);
      if (pageNumber === 1) {
        setFgUnloadingData([]);
        setTotalCount(0);
      }
      const res = await axios.get(`${baseURL}dispatch/fg-unloading`, {
        params: { startDate: startTime, endDate: endTime, page: pageNumber, limit },
      });
      if (res?.data?.success) {
        setFgUnloadingData((prev) =>
          pageNumber === 1 ? res.data.data : [...prev, ...res.data.data]
        );
        if (pageNumber === 1) setTotalCount(res.data.totalCount);
        setHasMore(res.data.data.length === limit);
      }
    } catch {
      toast.error("Failed to fetch FG Unloading data.");
    } finally {
      setLoading(false);
    }
  };

  const aggregateFgUnloadingData = () => {
    const agg = {};
    fgUnloadingData.forEach(({ ModelName, FGSerialNo }) => {
      if (!FGSerialNo || !ModelName) return;
      if (!agg[ModelName]) {
        agg[ModelName] = { startSerial: FGSerialNo, endSerial: FGSerialNo, count: 1 };
      } else {
        if (FGSerialNo > agg[ModelName].endSerial) agg[ModelName].endSerial = FGSerialNo;
        if (FGSerialNo < agg[ModelName].startSerial) agg[ModelName].startSerial = FGSerialNo;
        agg[ModelName].count += 1;
      }
    });
    return Object.entries(agg)
      .map(([ModelName, d]) => ({
        ModelName,
        StartSerial: d.startSerial,
        EndSerial: d.endSerial,
        TotalCount: d.count,
      }))
      .sort((a, b) => a.ModelName.localeCompare(b.ModelName));
  };

  useEffect(() => {
    if (page === 1) return;
    fetchFgUnloadingData(page);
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
      setFgUnloadingData([]);
      setTotalCount(0);
      setSelectedModelName(null);
      const res = await axios.get(`${baseURL}dispatch/quick-fg-unloading`, {
        params: { startDate: start, endDate: end },
      });
      if (res?.data?.success) {
        setFgUnloadingData(res.data.data);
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
    setSelectedModelName(null);
    fetchFgUnloadingData(1);
  };

  // Default to Today's data on first load instead of sitting empty until a
  // quick filter is clicked.
  useEffect(() => {
    runQuickFilter("tday");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const anyLoading = ydayLoading || todayLoading || monthLoading;

  const modelFilteredData = selectedModelName
    ? [...fgUnloadingData]
        .filter((i) => i.ModelName === selectedModelName)
        .sort((a, b) => b.FGSerialNo.localeCompare(a.FGSerialNo))
    : [...fgUnloadingData].sort((a, b) => b.FGSerialNo.localeCompare(a.FGSerialNo));

  const filteredData = useMemo(() => {
    if (!searchTerm.trim()) return modelFilteredData;
    const q = searchTerm.trim().toLowerCase();
    return modelFilteredData.filter((item) =>
      [item.ModelName, item.FGSerialNo, item.AssetCode, item.BatchCode, item.ScannerNo].some((v) =>
        v?.toString().toLowerCase().includes(q)
      )
    );
  }, [modelFilteredData, searchTerm]);

  const aggregated = aggregateFgUnloadingData();

  const loadingKey = ydayLoading
    ? "yday"
    : todayLoading
      ? "today"
      : monthLoading
        ? "mtd"
        : null;

  return (
    <ReportPage
      title="FG Unloading Report"
      subtitle="FG serial tracking & model summary"
      stats={[
        { label: "Total Records", value: totalCount, color: "blue" },
        {
          label: "Model Types",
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
        title="FG Unloading Overview"
        right={
          <span className="text-[11px] text-slate-400">
            {selectedModelName || searchTerm
              ? `${filteredData.length} of ${fgUnloadingData.length} records`
              : `${fgUnloadingData.length} records`}
          </span>
        }
      >
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* LEFT PANEL — UNLOADING RECORDS */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
            <SectionBar
              title="Unloading Details"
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
                  {fgUnloadingData.length > 0 && (
                    <ExportButton
                      data={fgUnloadingData}
                      filename="FG_Unloading_Records"
                    />
                  )}
                </>
              }
            />
            <div className="flex-1 min-h-0 min-w-0 overflow-auto">
              {anyLoading && fgUnloadingData.length === 0 ? (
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
                        "Batch Code",
                        "Scanner No.",
                        "Date Time",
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
                            <td className={tdText}>{item.BatchCode}</td>
                            <td className={tdText}>{item.ScannerNo}</td>
                            <td className={tdDate}>
                              {item.DateTime?.replace("T", " ").replace("Z", "")}
                            </td>
                          </tr>
                        );
                      })
                    ) : !loading ? (
                      <EmptyRow
                        colSpan={7}
                        message={
                          fgUnloadingData.length > 0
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

          {/* RIGHT PANEL — MODEL-WISE SUMMARY */}
          <SidePanel
            title="Model-wise Summary"
            right={
              aggregated.length > 0 && (
                <ExportButton
                  fetchData={aggregateFgUnloadingData}
                  filename="Dispatch_Unloading_Report"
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
                    <th className={`${thSideCls} text-left`}>Model</th>
                    <th className={`${thSideCls} text-right`}>Start</th>
                    <th className={`${thSideCls} text-right`}>End</th>
                    <th className={`${thSideCls} text-right`}>Qty</th>
                  </tr>
                </thead>
                <tbody>
                  {aggregated.map((item, index) => {
                    const isSelected = selectedModelName === item.ModelName;
                    return (
                      <tr
                        key={index}
                        onClick={() =>
                          setSelectedModelName(
                            isSelected ? null : item.ModelName,
                          )
                        }
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-blue-100"
                            : "hover:bg-white even:bg-white/60"
                        }`}
                      >
                        <td
                          className="px-3 py-2 border-b border-slate-100 font-medium text-slate-700 break-all"
                          title={item.ModelName}
                        >
                          {item.ModelName}
                        </td>
                        <td className="px-2 py-2 border-b border-slate-100 font-mono text-slate-500 text-right break-all">
                          {item.StartSerial}
                        </td>
                        <td className="px-2 py-2 border-b border-slate-100 font-mono text-slate-500 text-right break-all">
                          {item.EndSerial}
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

export default FGUnloadingReport;