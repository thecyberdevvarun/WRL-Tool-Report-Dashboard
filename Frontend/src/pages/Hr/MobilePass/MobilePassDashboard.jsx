import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import {
  Smartphone,
  ShieldCheck,
  Ban,
  Clock3,
  Plus,
  Eye,
  X,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { baseURL } from "../../../assets/assets.js";
import Loader from "../../../components/ui/Loader.jsx";
import GatePassHeader from "../../../components/hr/Gatepassheader.jsx";
import PassSticker from "../../../components/hr/PassSticker.jsx";
import {
  EmptyState,
  FilterPill,
  Avatar,
} from "../../../components/hr/Gatepassui.jsx";

const API = `${baseURL}mobile-pass/`;
const INPUT =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";
const COLORS = {
  Active: "bg-emerald-50 text-emerald-700",
  Revoked: "bg-red-50 text-red-700",
  Expired: "bg-amber-50 text-amber-700",
};
const errText = (e, f) => e.response?.data?.message || e.message || f;
const dateText = (v) =>
  v
    ? new Date(v).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : "—";

const Status = ({ value }) => (
  <span
    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${COLORS[value] || ""}`}
  >
    {value}
  </span>
);

const Modal = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-3">
    <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-xl bg-white p-4 shadow-2xl">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-bold text-slate-800">{title}</h2>
        <button onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
      </div>
      {children}
    </div>
  </div>
);

export default function MobilePassDashboard() {
  const navigate = useNavigate();
  const [passes, setPasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All");
  const [selected, setSelected] = useState(null);
  const [revoking, setRevoking] = useState(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const fetchPasses = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await axios.get(`${API}list`, {
        params: { q: search.trim(), status },
        withCredentials: true,
        timeout: 20000,
      });
      setPasses(res.data.data || []);
    } catch (e) {
      toast.error(errText(e, "Unable to load mobile passes"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [search, status]);

  useEffect(() => {
    const timer = setTimeout(fetchPasses, 250);
    return () => clearTimeout(timer);
  }, [fetchPasses]);

  const revoke = async () => {
    setSaving(true);
    try {
      await axios.put(
        `${API}${revoking.id}/revoke`,
        { reason: reason.trim() },
        { withCredentials: true, timeout: 20000 },
      );
      toast.success("Mobile pass revoked");
      setRevoking(null);
      await fetchPasses();
    } catch (e) {
      toast.error(errText(e, "Unable to revoke pass"));
    } finally {
      setSaving(false);
    }
  };

  const count = (s) => passes.filter((p) => p.status === s).length;
  const stats = [
    { label: "Records", value: passes.length, tone: "blue", icon: Smartphone },
    {
      label: "Active",
      value: count("Active"),
      tone: "emerald",
      icon: ShieldCheck,
    },
    { label: "Revoked", value: count("Revoked"), tone: "red", icon: Ban },
    { label: "Expired", value: count("Expired"), tone: "amber", icon: Clock3 },
  ];

  if (loading) return <Loader />;

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-100">
      <GatePassHeader
        icon={Smartphone}
        title="Mobile Pass"
        subtitle="QR code pass records"
        stats={stats}
        refreshing={refreshing}
        onRefresh={fetchPasses}
        refreshLabel="Refresh"
        extra={
          <button
            onClick={() => navigate("/employee/mobilepass/register")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white"
          >
            <Plus size={15} /> Register Pass
          </button>
        }
      />
      <div className="flex-1 overflow-y-auto p-4">
        <div className="mb-3 flex flex-col gap-2 sm:flex-row">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, user code, pass ID or department"
            className={INPUT}
          />
          <FilterPill
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            options={["All", "Active", "Revoked", "Expired"].map((s) => ({
              value: s,
              label: s === "All" ? "All Status" : s,
            }))}
          />
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[800px] text-left text-xs">
            <thead className="bg-slate-100 text-slate-500">
              <tr>
                {[
                  "User",
                  "Department",
                  "Pass ID",
                  "Registered",
                  "Validity",
                  "Status",
                  "Actions",
                ].map((h) => (
                  <th key={h} className="px-4 py-3">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {passes.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Avatar name={p.userName} size="sm" />
                      <div>
                        <b>{p.userName}</b>
                        <p className="text-slate-400">{p.userCode}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">{p.deptName}</td>
                  <td className="px-4 py-3 font-semibold">{p.passCode}</td>
                  <td className="px-4 py-3">{dateText(p.createdAt)}</td>
                  <td className="px-4 py-3">
                    {dateText(p.validFrom)} – {dateText(p.validTo)}
                  </td>
                  <td className="px-4 py-3">
                    <Status value={p.status} />
                  </td>
                  <td className="px-4 py-3">
                    <button
                      title="View details"
                      onClick={() => setSelected(p)}
                      className="p-2 hover:text-blue-600"
                    >
                      <Eye size={15} />
                    </button>
                    {p.status === "Active" && (
                      <button
                        title="Revoke pass"
                        onClick={() => {
                          setReason("");
                          setRevoking(p);
                        }}
                        className="p-2 hover:text-red-600"
                      >
                        <Ban size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!passes.length && (
            <EmptyState
              title="No mobile passes found"
              subtitle="Change the search or filter, or register a new pass."
            />
          )}
        </div>
      </div>

      {selected && (
        <Modal title="Mobile Pass Details" onClose={() => setSelected(null)}>
          <dl className="mb-4 grid grid-cols-2 gap-2 text-sm">
            {[
              ["User", selected.userName],
              ["User Code", selected.userCode],
              ["Department", selected.deptName],
              ["Sub Department", selected.subDeptName],
              ["Category", selected.category],
              ["Pass ID", selected.passCode],
              ["Valid From", dateText(selected.validFrom)],
              ["Valid To", dateText(selected.validTo)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-slate-50 p-2">
                <dt className="text-xs text-slate-400">{k}</dt>
                <dd className="break-words font-medium">{v || "—"}</dd>
              </div>
            ))}
          </dl>
          <PassSticker
            pass={selected}
            disabled={selected.status !== "Active"}
          />
        </Modal>
      )}

      {revoking && (
        <Modal
          title={`Revoke pass: ${revoking.userName}`}
          onClose={() => !saving && setRevoking(null)}
        >
          <p className="mb-2 text-xs text-amber-700">
            Its QR code will show as not valid. This cannot be undone.
          </p>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            maxLength={300}
            placeholder="Reason for revocation"
            className={INPUT}
          />
          <button
            onClick={revoke}
            disabled={!reason.trim() || saving}
            className="mt-3 w-full rounded-lg bg-red-600 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            {saving ? "Revoking…" : "Confirm revoke"}
          </button>
        </Modal>
      )}
    </div>
  );
}
