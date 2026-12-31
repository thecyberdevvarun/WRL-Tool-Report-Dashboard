import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  Search,
  Smartphone,
  ShieldCheck,
  Ban,
  Clock3,
  Plus,
  Eye,
  Printer,
  X,
  AlertTriangle,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import Barcode from "react-barcode";
import axios from "axios";

import { baseURL } from "../../../assets/assets.js";
import Loader from "../../../components/ui/Loader.jsx";
import GatePassHeader from "../../../components/hr/Gatepassheader.jsx";
import {
  EmptyState,
  FilterPill,
  Avatar,
} from "../../../components/hr/Gatepassui.jsx";

// API configuration
const MOBILE_PASS_API = `${baseURL}mobile-pass/`;

const getApiError = (error, fallback = "Something went wrong") =>
  error?.response?.data?.message ||
  error?.response?.data?.error ||
  error?.message ||
  fallback;

// Extract API response data without creating fallback records.
const unwrapApiData = (response) => {
  const body = response?.data;

  return body && Object.prototype.hasOwnProperty.call(body, "data")
    ? body.data
    : body;
};

const INPUT =
  "w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

const dateText = (value) => {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const statusClass = (status) =>
  ({
    Active: "bg-emerald-50 text-emerald-700 border-emerald-200",
    Revoked: "bg-red-50 text-red-700 border-red-200",
    Expired: "bg-amber-50 text-amber-700 border-amber-200",
  })[status] || "bg-slate-100 text-slate-600 border-slate-200";

const Status = ({ value }) => (
  <span
    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold ${statusClass(value)}`}
  >
    <span className="h-1.5 w-1.5 rounded-full bg-current" />
    {value || "Unknown"}
  </span>
);

// ============================================================
// MOBILE PASS DETAILS MODAL
// ============================================================

function PassDetailsModal({ pass, onClose }) {
  if (!pass) return null;

  const barcodeValue = pass.barcodeValue || pass.passCode;

  const print = () => {
    if (!barcodeValue) {
      return toast.error("Barcode data is unavailable");
    }

    const node = document.getElementById("mobile-pass-print-barcode");

    if (!node) {
      return toast.error("Barcode is not ready");
    }

    const safe = (value) =>
      String(value ?? "").replace(
        /[&<>"']/g,
        (character) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
          })[character],
      );

    const win = window.open("", "_blank", "width=520,height=520");

    if (!win) {
      return toast.error("Please allow pop-ups to print the sticker");
    }

    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Mobile Pass Sticker</title>
          <style>
            body {
              font-family: Arial, sans-serif;
              text-align: center;
              padding: 20px;
              color: #111;
            }

            .sticker {
              width: 340px;
              margin: auto;
              border: 1px solid #ddd;
              padding: 18px;
              border-radius: 8px;
            }

            .brand {
              font-size: 12px;
              font-weight: bold;
              letter-spacing: 1px;
            }

            .name {
              font-size: 16px;
              font-weight: bold;
              margin: 12px 0 4px;
            }

            .meta {
              font-size: 11px;
              color: #555;
              margin: 4px;
            }

            .barcode {
              margin: 12px auto;
            }
          </style>
        </head>

        <body>
          <div class="sticker">
            <div class="brand">
              WESTERN REFRIGERATION · MOBILE PASS
            </div>

            <div class="name">
              ${safe(pass.userName)}
            </div>

            <div class="meta">
              User Code: ${safe(pass.userCode)}
            </div>

            <div class="meta">
              Pass ID: ${safe(pass.passCode)}
            </div>

            <div class="barcode">
              ${node.outerHTML}
            </div>

            <div class="meta">
              Present this sticker with the registered device
            </div>
          </div>

          <script>
            window.onload = () => {
              window.print();
              window.close();
            };
          </script>
        </body>
      </html>
    `);

    win.document.close();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-3 sm:p-5"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-100 px-4 py-3 sm:px-5">
          <div>
            <h2 className="text-base font-bold text-slate-800">
              Mobile Pass Details
            </h2>

            <p className="mt-0.5 text-xs text-slate-400">
              Pass information and barcode sticker
            </p>
          </div>

          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={18} />
          </button>
        </div>

        <div className="grid gap-4 p-4 sm:grid-cols-[1fr_190px] sm:p-5">
          {/* Pass Information */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              ["User", pass.userName],
              ["User Code", pass.userCode],
              ["Department", pass.deptName],
              ["Sub Department", pass.subDeptName],
              ["Category", pass.category],
              ["Shift", pass.shift],
              [
                "Mobile",
                [pass.mobileBrand, pass.mobileModel].filter(Boolean).join(" "),
              ],
              ["Mobile Last 4", pass.mobileLast4],
              ["Valid From", dateText(pass.validFrom)],
              ["Valid To", dateText(pass.validTo)],
            ].map(([label, value]) => (
              <div
                key={label}
                className="min-w-0 rounded-lg bg-slate-50 px-3 py-2"
              >
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  {label}
                </p>

                <p className="mt-1 break-words text-sm font-medium text-slate-700">
                  {value || "—"}
                </p>
              </div>
            ))}

            {/* Status */}
            <div className="col-span-full flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Status
                </p>

                <div className="mt-1">
                  <Status value={pass.status} />
                </div>
              </div>

              <div className="text-right">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Pass ID
                </p>

                <p className="mt-1 text-sm font-bold text-slate-700">
                  {pass.passCode || "—"}
                </p>
              </div>
            </div>
          </div>

          {/* Barcode */}
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-3 text-center">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
              Barcode Sticker
            </p>

            <div
              id="mobile-pass-print-barcode"
              className="mt-3 max-w-full overflow-hidden"
            >
              {barcodeValue ? (
                <Barcode
                  value={String(barcodeValue)}
                  width={1.5}
                  height={54}
                  fontSize={11}
                  margin={4}
                  displayValue
                />
              ) : (
                <p className="py-6 text-xs text-red-500">
                  Barcode data unavailable
                </p>
              )}
            </div>

            {barcodeValue && (
              <p className="mt-2 break-all text-[10px] text-slate-400">
                {barcodeValue}
              </p>
            )}

            <button
              onClick={print}
              disabled={pass.status !== "Active" || !barcodeValue}
              className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Printer size={14} />
              Print Sticker
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-slate-100 px-4 py-3">
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// REVOKE MOBILE PASS MODAL
// ============================================================

function RevokeModal({ pass, onClose, onConfirm, loading }) {
  const [reason, setReason] = useState("");

  if (!pass) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-3"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div>
            <h2 className="text-sm font-bold text-slate-800">
              Revoke Mobile Pass
            </h2>

            <p className="mt-0.5 text-xs text-slate-400">
              {pass.userName || "—"} · {pass.userCode || "—"}
            </p>
          </div>

          <button
            onClick={onClose}
            disabled={loading}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 disabled:opacity-50"
          >
            <X size={17} />
          </button>
        </div>

        <div className="p-4">
          <div className="mb-3 flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            Revoking this pass will invalidate its barcode. This action cannot
            be undone.
          </div>

          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Reason for revocation <span className="text-red-500">*</span>
          </label>

          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            maxLength={300}
            placeholder="Enter reason..."
            className={INPUT + " resize-y"}
            disabled={loading}
          />

          <div className="mt-3 flex justify-end gap-2">
            <button
              onClick={onClose}
              disabled={loading}
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-50"
            >
              Cancel
            </button>

            <button
              disabled={!reason.trim() || loading}
              onClick={() => onConfirm(reason.trim())}
              className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {loading ? "Revoking…" : "Confirm Revoke"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// MOBILE PASS DASHBOARD
// ============================================================

export default function MobilePassDashboard() {
  const navigate = useNavigate();

  // Only real API records are stored here.
  const [passes, setPasses] = useState([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All");

  const [selected, setSelected] = useState(null);
  const [revoking, setRevoking] = useState(null);
  const [saving, setSaving] = useState(false);

  // ==========================================================
  // FETCH MOBILE PASSES
  // ==========================================================

  const fetchPasses = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const response = await axios.get(`${MOBILE_PASS_API}list`, {
          params: {
            q: search.trim(),
            status: status === "All" ? "" : status,
          },
          withCredentials: true,
          timeout: 20000,
        });

        const data = unwrapApiData(response);

        // Do not accept unexpected API structures.
        if (!Array.isArray(data)) {
          throw new Error(
            "Invalid Mobile Pass list API response. Expected an array.",
          );
        }

        // Store only records returned by the backend.
        setPasses(data);
      } catch (error) {
        toast.error(getApiError(error, "Unable to load mobile passes"));

        // No dummy data or fallback records are inserted.
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [search, status],
  );

  // Fetch actual backend records when search or status changes.
  useEffect(() => {
    const timer = setTimeout(() => {
      fetchPasses();
    }, 250);

    return () => clearTimeout(timer);
  }, [fetchPasses]);

  // ==========================================================
  // DASHBOARD STATISTICS
  // ==========================================================

  const counts = useMemo(
    () => ({
      total: passes.length,

      active: passes.filter((pass) => pass.status === "Active").length,

      revoked: passes.filter((pass) => pass.status === "Revoked").length,

      expired: passes.filter((pass) => pass.status === "Expired").length,
    }),
    [passes],
  );

  const stats = [
    {
      label: "Records",
      value: counts.total,
      tone: "blue",
      icon: Smartphone,
    },
    {
      label: "Active",
      value: counts.active,
      tone: "emerald",
      icon: ShieldCheck,
    },
    {
      label: "Revoked",
      value: counts.revoked,
      tone: "red",
      icon: Ban,
    },
    {
      label: "Expired",
      value: counts.expired,
      tone: "amber",
      icon: Clock3,
    },
  ];

  // ==========================================================
  // REVOKE MOBILE PASS
  // ==========================================================

  const handleRevoke = async (reason) => {
    if (!revoking?.id || !reason?.trim()) {
      return;
    }

    setSaving(true);

    try {
      await axios.put(
        `${MOBILE_PASS_API}${encodeURIComponent(revoking.id)}/revoke`,
        {
          reason: reason.trim(),
        },
        {
          withCredentials: true,
          timeout: 20000,
        },
      );

      toast.success("Mobile pass revoked");

      setRevoking(null);

      // Reload actual records from the backend.
      await fetchPasses(true);
    } catch (error) {
      toast.error(getApiError(error, "Unable to revoke pass"));
    } finally {
      setSaving(false);
    }
  };

  // ==========================================================
  // ROW ACTIONS
  // ==========================================================

  const actions = (pass) => (
    <div className="flex items-center gap-1">
      <button
        title="View details"
        onClick={() => setSelected(pass)}
        className="rounded-md p-2 text-slate-500 hover:bg-blue-50 hover:text-blue-600"
      >
        <Eye size={15} />
      </button>

      {pass.status === "Active" && (
        <button
          title="Revoke pass"
          onClick={() => setRevoking(pass)}
          className="rounded-md p-2 text-slate-500 hover:bg-red-50 hover:text-red-600"
        >
          <Ban size={15} />
        </button>
      )}
    </div>
  );

  // ==========================================================
  // LOADING
  // ==========================================================

  if (loading && !passes.length) {
    return <Loader />;
  }

  // ==========================================================
  // DASHBOARD UI
  // ==========================================================

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-slate-100">
      {/* Header */}
      <GatePassHeader
        icon={Smartphone}
        title="Mobile Pass"
        subtitle="Registered mobile devices and barcode pass records"
        stats={stats}
        refreshing={refreshing}
        onRefresh={() => fetchPasses(true)}
        refreshLabel="Refresh"
        extra={
          <button
            onClick={() => navigate("/employee/mobilepass/register")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-700"
          >
            <Plus size={15} />
            Register Pass
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto p-3 sm:p-4">
        {/* Search and Filters */}
        <div className="mb-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0 flex-1">
              <label className="mb-1 block text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                Search records
              </label>

              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />

                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search user name, user code, pass ID or department…"
                  className={INPUT + " pl-9"}
                />

                {search && (
                  <button
                    onClick={() => setSearch("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Status
              </span>

              <FilterPill
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                options={[
                  { value: "All", label: "All Status" },
                  { value: "Active", label: "Active" },
                  { value: "Revoked", label: "Revoked" },
                  { value: "Expired", label: "Expired" },
                ]}
              />

              <span className="text-[11px] text-slate-400">
                {passes.length} record
                {passes.length === 1 ? "" : "s"}
              </span>
            </div>
          </div>
        </div>

        {/* Desktop Table */}
        <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm md:block">
          <div className="overflow-x-auto">
            <table className="min-w-[850px] w-full text-left text-xs">
              <thead className="bg-slate-100 text-[10px] uppercase tracking-wide text-slate-500">
                <tr>
                  {[
                    "User",
                    "Department",
                    "Pass ID",
                    "Registered",
                    "Validity",
                    "Status",
                    "Actions",
                  ].map((heading) => (
                    <th
                      key={heading}
                      className="border-b border-slate-200 px-4 py-3 font-bold"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {passes.map((pass) => (
                  <tr key={pass.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <Avatar name={pass.userName} size="sm" />

                        <div className="min-w-0">
                          <p className="font-semibold text-slate-700">
                            {pass.userName || "—"}
                          </p>

                          <p className="mt-0.5 text-[10px] text-slate-400">
                            {pass.userCode || "—"}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-3 text-slate-600">
                      {pass.deptName || "—"}
                    </td>

                    <td className="px-4 py-3 font-semibold text-slate-700">
                      {pass.passCode || "—"}
                    </td>

                    <td className="px-4 py-3 text-slate-500">
                      {dateText(pass.createdAt)}
                    </td>

                    <td className="px-4 py-3 text-slate-500">
                      {dateText(pass.validFrom)} – {dateText(pass.validTo)}
                    </td>

                    <td className="px-4 py-3">
                      <Status value={pass.status} />
                    </td>

                    <td className="px-4 py-3">{actions(pass)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!passes.length && (
            <EmptyState
              title="No mobile passes found"
              subtitle="Change the search or filters, or register a new mobile pass."
            />
          )}
        </div>

        {/* Mobile Cards */}
        <div className="space-y-2 md:hidden">
          {passes.map((pass) => (
            <article
              key={pass.id}
              className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm"
            >
              <div className="flex items-start gap-3">
                <Avatar name={pass.userName} size="md" />

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="truncate text-sm font-bold text-slate-700">
                      {pass.userName || "—"}
                    </p>

                    <Status value={pass.status} />
                  </div>

                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {pass.userCode || "—"} · {pass.deptName || "No department"}
                  </p>

                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <div className="rounded-lg bg-slate-50 px-2.5 py-2">
                      <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                        Pass ID
                      </p>

                      <p className="mt-0.5 text-xs font-semibold text-slate-700">
                        {pass.passCode || "—"}
                      </p>
                    </div>

                    <div className="rounded-lg bg-slate-50 px-2.5 py-2">
                      <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                        Valid Until
                      </p>

                      <p className="mt-0.5 text-xs font-semibold text-slate-700">
                        {dateText(pass.validTo)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="shrink-0">{actions(pass)}</div>
              </div>
            </article>
          ))}

          {!passes.length && (
            <div className="rounded-xl border border-slate-200 bg-white">
              <EmptyState
                title="No mobile passes found"
                subtitle="Change the search or filters, or register a new mobile pass."
              />
            </div>
          )}
        </div>
      </div>

      {/* Details Modal */}
      {selected && (
        <PassDetailsModal pass={selected} onClose={() => setSelected(null)} />
      )}

      {/* Revoke Modal */}
      <RevokeModal
        pass={revoking}
        onClose={() => !saving && setRevoking(null)}
        onConfirm={handleRevoke}
        loading={saving}
      />
    </div>
  );
}
