import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import { Search, Loader2, PackageOpen, RefreshCw, Mail, X } from "lucide-react";
import SelectField from "../../../components/ui/SelectField.jsx";
import ExportButton from "../../../components/ui/ExportButton.jsx";
import { baseURL } from "../../../assets/assets.js";
import UnloadingPendingMailDialog from "../../../components/Logistic/UnloadingPendingMailDialog";

// FG units label-printed since 1 Aug 2026 but never scanned at FG Unloading.
// Counterpart of the "Unloading Status" report. The backend returns rows
// sorted by label-print date (oldest first).
// Layout/styling mirrors Production › Overview.

const COLUMNS = [
  ["ModelName", "Model Name"],
  ["FGSerialNo", "FG Serial No."],
  ["AssetTag", "Asset Tag"],
  ["CustomerQR", "Customer QR"],
  ["NFC_UID", "NFC UID"],
  ["Month", "Month"],
  ["AgeDays", "Age (Days)"],
];

const Spinner = ({ cls = "w-4 h-4" }) => (
  <Loader2 className={`animate-spin ${cls}`} />
);

const ageStyle = (d) =>
  d > 30
    ? "bg-red-100 text-red-700"
    : d > 7
      ? "bg-amber-100 text-amber-700"
      : "bg-emerald-100 text-emerald-700";

const th =
  "sticky top-0 z-20 bg-slate-100 px-3 py-2.5 font-semibold text-slate-600 border-b border-slate-200 whitespace-nowrap";
const thSide =
  "sticky top-0 z-20 bg-slate-100 px-3 py-2.5 font-semibold text-slate-500 border-b border-slate-200";

// Overview-style side table: label | qty pill, rows clickable
const SideTable = ({ title, rows, selected, onSelect }) => (
  <table className="w-full text-xs text-left border-separate border-spacing-0">
    <thead>
      <tr>
        <th className={`${thSide} text-left`}>{title}</th>
        <th className={`${thSide} text-right`}>Qty</th>
      </tr>
    </thead>
    <tbody>
      {rows.map(([label, n]) => (
        <tr
          key={label}
          onClick={() => onSelect(label)}
          className={`cursor-pointer transition-colors ${
            selected === label
              ? "bg-blue-100"
              : "hover:bg-white even:bg-white/60"
          }`}
        >
          <td
            className="px-3 py-2 border-b border-slate-100 font-medium text-slate-700 break-all"
            title={label}
          >
            {label}
          </td>
          <td className="px-3 py-2 border-b border-slate-100 text-right">
            <span
              className={`inline-block font-bold px-2 py-0.5 rounded-md text-[11px] ${
                selected === label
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
);

const UnloadingPending = () => {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [month, setMonth] = useState("all");
  const [model, setModel] = useState(null);
  const [mailOpen, setMailOpen] = useState(false);

  const fetchData = async () => {
    setLoading(true);
    try {
      const res = await axios.get(`${baseURL}dispatch/unloading-pending`);
      if (res?.data?.success) setData(res.data.data);
    } catch {
      toast.error("Failed to fetch Unloading Pending report.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Months in data order (already oldest → newest from the API)
  const months = useMemo(() => [...new Set(data.map((r) => r.Month))], [data]);

  const filteredData = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return data.filter(
      (r) =>
        (month === "all" || r.Month === month) &&
        (!model || r.ModelName === model) &&
        (!q ||
          COLUMNS.some(([k]) =>
            String(r[k] ?? "")
              .toLowerCase()
              .includes(q),
          )),
    );
  }, [data, searchTerm, month, model]);

  // Month list ignores the month filter (so it stays clickable);
  // model list ignores the model filter for the same reason.
  const monthSummary = useMemo(() => {
    const m = new Map();
    data
      .filter((r) => !model || r.ModelName === model)
      .forEach((r) => m.set(r.Month, (m.get(r.Month) || 0) + 1));
    return [...m.entries()];
  }, [data, model]);
  const modelSummary = useMemo(() => {
    const m = new Map();
    data
      .filter((r) => month === "all" || r.Month === month)
      .forEach((r) => {
        const k = r.ModelName || "—";
        m.set(k, (m.get(k) || 0) + 1);
      });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [data, month]);

  const over30 = useMemo(
    () => data.filter((r) => r.AgeDays > 30).length,
    [data],
  );

  const exportRows = async () =>
    filteredData.map((r) =>
      Object.fromEntries(COLUMNS.map(([k, label]) => [label, r[k] ?? ""])),
    );

  const filtered = month !== "all" || model || searchTerm;

  return (
    <div className="h-full flex flex-col bg-slate-100 overflow-hidden">
      {/* ── Page Header ── */}
      <div className="sticky top-0 z-20 bg-white border-b border-slate-200 px-5 py-3 flex items-center justify-between shadow-sm shrink-0">
        <div>
          <h1 className="text-lg font-bold text-slate-800 tracking-tight leading-tight">
            Unloading Pending
          </h1>
          <p className="text-[11px] text-slate-400">
            FG label printed since 1 Aug 2026, not yet scanned at FG Unloading
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex flex-col items-center px-4 py-1.5 rounded-lg bg-blue-50 border border-blue-100 min-w-22.5">
            <span className="text-xl font-bold font-mono text-blue-700">
              {data.length}
            </span>
            <span className="text-[10px] text-blue-500 font-medium uppercase tracking-wide">
              Total Pending
            </span>
          </div>
          {data.length > 0 && (
            <div className="flex flex-col items-center px-4 py-1.5 rounded-lg bg-red-50 border border-red-100 min-w-22.5">
              <span className="text-xl font-bold font-mono text-red-700">
                {over30}
              </span>
              <span className="text-[10px] text-red-500 font-medium uppercase tracking-wide">
                Over 30 Days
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
            <div className="min-w-47.5 flex-1">
              <SelectField
                label="Month"
                options={[
                  { label: "All months", value: "all" },
                  ...months.map((m) => ({ label: m, value: m })),
                ]}
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              />
            </div>

            <div className="min-w-60 flex-2">
              <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1">
                Search
              </label>
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Serial, model, asset tag, QR, NFC…"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-8 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                />
                {searchTerm && (
                  <button
                    onClick={() => setSearchTerm("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 pb-0.5 flex-wrap">
              <button
                onClick={fetchData}
                disabled={loading}
                className={`flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
                  loading
                    ? "bg-slate-200 text-slate-400 cursor-not-allowed"
                    : "bg-blue-600 hover:bg-blue-700 text-white shadow-sm shadow-blue-200"
                }`}
              >
                {loading ? (
                  <Spinner cls="w-4 h-4" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                {loading ? "Fetching…" : "Refresh"}
              </button>

              <button
                onClick={() => setMailOpen(true)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm"
              >
                <Mail className="w-4 h-4" />
                Mail Recipients
              </button>
            </div>
          </div>
        </div>

        {/* ── Report Container ── */}
        <div className="flex-1 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col min-h-0">
          <div className="flex items-center justify-between px-4 py-2.5 border-b bg-slate-100 border-slate-200 shrink-0">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Unloading Pending
            </span>
            <span className="text-[11px] text-slate-400">
              {filtered
                ? `${filteredData.length} of ${data.length} records`
                : `${data.length} records`}
            </span>
          </div>

          {/* ── Two Panel Body ── */}
          <div className="flex-1 flex min-h-0 overflow-hidden">
            {/* LEFT PANEL — PENDING UNITS */}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 border-b bg-slate-100 border-slate-200 shrink-0">
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Pending Units
                </span>
                {data.length > 0 && (
                  <ExportButton
                    fetchData={exportRows}
                    filename="Unloading_Pending"
                  />
                )}
              </div>

              <div className="flex-1 min-h-0 min-w-0 overflow-auto">
                {loading && data.length === 0 ? (
                  <div className="flex items-center justify-center h-full gap-2 text-blue-600">
                    <Spinner cls="w-5 h-5" />
                    <span className="text-sm">Loading…</span>
                  </div>
                ) : (
                  <table className="w-full text-xs text-left border-separate border-spacing-0">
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
                      {filteredData.length > 0 ? (
                        filteredData.map((r, i) => (
                          <tr
                            key={r.FGSerialNo}
                            className="hover:bg-blue-50/60 transition-colors even:bg-slate-50/40"
                          >
                            <td className="px-3 py-2 border-b border-slate-100 font-mono text-slate-400 whitespace-nowrap">
                              {i + 1}
                            </td>
                            <td className="px-3 py-2 border-b border-slate-100 font-medium text-slate-800 whitespace-nowrap">
                              {r.ModelName ?? ""}
                            </td>
                            <td className="px-3 py-2 border-b border-slate-100 font-mono text-slate-700 whitespace-nowrap">
                              {r.FGSerialNo}
                            </td>
                            <td className="px-3 py-2 border-b border-slate-100 text-slate-600 whitespace-nowrap">
                              {r.AssetTag ?? ""}
                            </td>
                            <td className="px-3 py-2 border-b border-slate-100 text-slate-600 whitespace-nowrap">
                              {r.CustomerQR ?? ""}
                            </td>
                            <td className="px-3 py-2 border-b border-slate-100 text-slate-600 whitespace-nowrap">
                              {r.NFC_UID ?? ""}
                            </td>
                            <td className="px-3 py-2 border-b border-slate-100 text-slate-600 whitespace-nowrap">
                              {r.Month}
                            </td>
                            <td className="px-3 py-2 border-b border-slate-100 whitespace-nowrap">
                              <span
                                className={`inline-block font-bold px-2 py-0.5 rounded-md text-[11px] ${ageStyle(r.AgeDays)}`}
                              >
                                {r.AgeDays}
                              </span>
                            </td>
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
                                  : "No pending units."}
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

            {/* RIGHT PANEL — SUMMARY */}
            <div className="w-105 shrink-0 border-l border-slate-200 flex flex-col min-h-0 bg-slate-50/50">
              <div className="flex items-center justify-between px-3 py-2.5 border-b bg-slate-100 border-slate-200 shrink-0">
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Summary
                </span>
              </div>

              <div className="flex-1 min-h-0 overflow-auto">
                {loading && data.length === 0 ? (
                  <div className="flex items-center justify-center h-20 gap-2 text-slate-400 text-xs">
                    <Spinner cls="w-4 h-4" />
                    Loading…
                  </div>
                ) : data.length === 0 ? (
                  <p className="text-center text-slate-400 text-xs py-10">
                    No summary yet.
                  </p>
                ) : (
                  <>
                    <SideTable
                      title="Month"
                      rows={monthSummary}
                      selected={month}
                      onSelect={(m) => setMonth((p) => (p === m ? "all" : m))}
                    />
                    <div className="mt-3">
                      <SideTable
                        title="Model"
                        rows={modelSummary}
                        selected={model}
                        onSelect={(m) =>
                          setModel((p) => (p === m || m === "—" ? null : m))
                        }
                      />
                    </div>
                  </>
                )}
              </div>

              {data.length > 0 && (
                <p className="text-[10px] text-slate-400 text-center px-3 py-2 border-t border-slate-200 shrink-0">
                  Tap a row to filter · tap again to clear
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      <UnloadingPendingMailDialog
        open={mailOpen}
        onClose={() => setMailOpen(false)}
      />
    </div>
  );
};

export default UnloadingPending;
