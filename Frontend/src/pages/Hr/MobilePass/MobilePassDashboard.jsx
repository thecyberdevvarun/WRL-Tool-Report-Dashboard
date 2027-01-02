import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import { Plus, Search, Smartphone, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { baseURL } from "../../../assets/assets.js";
import Loader from "../../../components/ui/Loader.jsx";
import GatePassHeader from "../../../components/Hr/Gatepassheader.jsx";
import PassPrinter from "../../../components/Hr/PassPrinter.jsx";
import PassSticker from "../../../components/Hr/PassSticker.jsx";
import { Avatar, EmptyState } from "../../../components/Hr/Gatepassui.jsx";

const API = `${baseURL}mobile-pass/`;
const OPTIONS = { withCredentials: true, timeout: 20000 };
const PAGE = 50; // rows added at a time, to keep a long list fast
const SOON_DAYS = 7;
const INPUT =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";
const COLORS = {
  Active: "border-emerald-200 bg-emerald-50 text-emerald-700",
  Revoked: "border-red-200 bg-red-50 text-red-700",
  Expired: "border-slate-200 bg-slate-100 text-slate-600",
};
const COLUMNS =
  "md:grid-cols-[minmax(0,2fr)_minmax(0,1.6fr)_minmax(0,1.3fr)_minmax(0,1.3fr)_5.5rem]";

const errText = (e, f) => e.response?.data?.message || e.message || f;
// The server sends plant dates marked as UTC, so read the date part as it is.
const day = (v) => (v ? String(v).slice(0, 10) : "");
const dateText = (v) => day(v).split("-").reverse().join("-") || "—";
const today = () => new Date().toLocaleDateString("en-CA"); // local YYYY-MM-DD
const daysLeft = (p) =>
  p.status === "Active" && p.validTo
    ? Math.round((Date.parse(day(p.validTo)) - Date.parse(today())) / 86400000)
    : null;
const isSoon = (p) => {
  const left = daysLeft(p);
  return left !== null && left <= SOON_DAYS;
};
const leftText = (left) =>
  left === 0 ? "Expires today" : `${left} ${left === 1 ? "day" : "days"} left`;

const TABS = [
  { key: "all", label: "All", test: () => true },
  { key: "active", label: "Active", test: (p) => p.status === "Active" },
  { key: "soon", label: `Expiring in ${SOON_DAYS} days`, test: isSoon },
  { key: "expired", label: "Expired", test: (p) => p.status === "Expired" },
  { key: "revoked", label: "Revoked", test: (p) => p.status === "Revoked" },
];

const namesOf = (passes, key) =>
  [...new Set(passes.map((p) => p[key]).filter(Boolean))].sort();

const Status = ({ value }) => (
  <span
    className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${COLORS[value] || ""}`}
  >
    {value}
  </span>
);

const Select = ({ label, value, onChange, options }) => (
  <select
    aria-label={label}
    value={value}
    onChange={(e) => onChange(e.target.value)}
    className={`${INPUT} md:w-52`}
  >
    <option value="">{label}</option>
    {options.map((o) => (
      <option key={o}>{o}</option>
    ))}
  </select>
);

function PassDetails({ pass, onClose, onRevoked }) {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const left = daysLeft(pass);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !saving && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const revoke = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await axios.put(
        `${API}${pass.id}/revoke`,
        { reason: reason.trim() },
        OPTIONS,
      );
      toast.success("Mobile pass revoked");
      onRevoked();
    } catch (err) {
      toast.error(errText(err, "Unable to revoke pass"));
      setSaving(false);
    }
  };

  const rows = [
    ["Department", pass.deptName],
    pass.subDeptName !== pass.deptName && ["Sub department", pass.subDeptName],
    ["Category", pass.category],
    ["Valid", `${dateText(pass.validFrom)} to ${dateText(pass.validTo)}`],
    [
      "Approved by",
      `${pass.deptHeadName || "—"} on ${dateText(pass.deptHeadConfirmedAt)}`,
    ],
    ["Registered by", `${pass.registeredBy} on ${dateText(pass.createdAt)}`],
    ["Remarks", pass.deptHeadRemarks],
    pass.status === "Revoked" && [
      "Revoked by",
      `${pass.revokedBy} on ${dateText(pass.revokedAt)}`,
    ],
    pass.status === "Revoked" && ["Revoke reason", pass.revokeReason],
  ].filter((row) => row && row[1]);

  // Drawn in the page body so the app header cannot cover it.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/40"
      onClick={() => !saving && onClose()}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Mobile pass details"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-md flex-col bg-white shadow-xl"
      >
        <div className="flex items-center gap-3 border-b border-slate-200 p-4">
          <Avatar name={pass.userName} empCode={pass.userCode} size="lg" />
          <div className="min-w-0 flex-1">
            <h2 className="font-bold text-slate-800">{pass.userName}</h2>
            <p className="text-sm text-slate-500">{pass.userCode}</p>
          </div>
          <button
            autoFocus
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
          >
            <X size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="mb-3 flex items-center gap-2 text-sm text-slate-600">
            <Status value={pass.status} />
            {left !== null && leftText(left)}
          </div>
          <dl className="divide-y divide-slate-100 text-sm">
            {rows.map(([label, value]) => (
              <div key={label} className="flex gap-3 py-2">
                <dt className="w-32 shrink-0 text-slate-500">{label}</dt>
                <dd className="min-w-0 break-words font-medium text-slate-800">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {pass.status === "Active" ? (
            <div className="mt-4 rounded-xl border border-slate-200 p-4">
              <PassSticker pass={pass} />
              <div className="mt-4">
                <PassPrinter passes={[pass]} />
              </div>
            </div>
          ) : (
            <p className="mt-4 text-sm text-slate-500">
              Pass ID {pass.passCode}. It no longer scans as valid.
            </p>
          )}
        </div>

        {pass.status === "Active" && (
          <div className="border-t border-slate-200 p-4">
            {asking ? (
              <form onSubmit={revoke}>
                <label className="block text-sm font-semibold text-slate-700">
                  Reason for revoking
                  <textarea
                    autoFocus
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    rows={2}
                    maxLength={300}
                    className={`${INPUT} mt-1 font-normal`}
                  />
                </label>
                <p className="mt-1 text-xs text-slate-500">
                  The QR code stops working at once. This cannot be undone.
                </p>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setAsking(false)}
                    className="flex-1 rounded-lg border border-slate-300 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    Keep pass
                  </button>
                  <button
                    disabled={!reason.trim() || saving}
                    className="flex-1 rounded-lg bg-red-600 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    {saving ? "Revoking…" : "Revoke pass"}
                  </button>
                </div>
              </form>
            ) : (
              <button
                onClick={() => setAsking(true)}
                className="w-full rounded-lg border border-red-200 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-50"
              >
                Revoke pass
              </button>
            )}
          </div>
        )}
      </aside>
    </div>,
    document.body,
  );
}

const PassRow = ({ pass, onOpen }) => {
  const left = daysLeft(pass);
  return (
    <li
      onClick={onOpen}
      className={`grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-sm hover:bg-slate-50 ${COLUMNS}`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <Avatar name={pass.userName} empCode={pass.userCode} />
        <div className="min-w-0">
          <button
            type="button"
            className="block max-w-full truncate text-left font-semibold text-slate-800 hover:text-blue-700"
          >
            {pass.userName}
          </button>
          <p className="text-xs text-slate-500">{pass.userCode}</p>
        </div>
      </div>
      <div className="order-3 col-span-2 min-w-0 pl-[3.25rem] text-xs md:order-none md:col-span-1 md:pl-0">
        <p className="truncate text-slate-700 md:text-sm">{pass.deptName}</p>
        <p className="truncate text-slate-500">{pass.category}</p>
      </div>
      <p className="hidden truncate text-slate-600 md:block">{pass.passCode}</p>
      <div className="order-4 col-span-2 pl-[3.25rem] text-xs md:order-none md:col-span-1 md:pl-0">
        <p className="text-slate-700 md:text-sm">
          {pass.validTo ? `Until ${dateText(pass.validTo)}` : "No end date"}
        </p>
        {left !== null && (
          <p
            className={
              isSoon(pass) ? "font-semibold text-amber-700" : "text-slate-500"
            }
          >
            {leftText(left)}
          </p>
        )}
      </div>
      <div>
        <Status value={pass.status} />
      </div>
    </li>
  );
};

export default function MobilePassDashboard() {
  const navigate = useNavigate();
  const [passes, setPasses] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState("");
  const [tab, setTab] = useState("all");
  const [search, setSearch] = useState("");
  const [dept, setDept] = useState("");
  const [category, setCategory] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState(null);

  // Load everything once, so the tab counts stay right while filtering.
  const fetchPasses = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await axios.get(`${API}list`, OPTIONS);
      setPasses(res.data.data || []);
      setFailed("");
    } catch (e) {
      const message = errText(e, "Unable to load mobile passes");
      setPasses((old) => old || []);
      setFailed(message);
      toast.error(message);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchPasses();
  }, [fetchPasses]);

  const close = useCallback(() => setSelected(null), []);

  const matching = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/);
    return (passes || []).filter((p) => {
      const text =
        `${p.userName} ${p.userCode} ${p.passCode} ${p.deptName}`.toLowerCase();
      return (
        (!dept || p.deptName === dept) &&
        (!category || p.category === category) &&
        words.every((w) => text.includes(w))
      );
    });
  }, [passes, search, dept, category]);

  if (!passes) return <Loader />;

  const shown = matching.filter(TABS.find((t) => t.key === tab).test);
  const filter = (set) => (value) => {
    set(value);
    setLimit(PAGE);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-100">
      <GatePassHeader
        icon={Smartphone}
        title="Mobile Pass"
        subtitle="Who may carry a phone, and until when"
        refreshing={refreshing}
        onRefresh={fetchPasses}
        extra={
          <button
            onClick={() => navigate("/employee/mobilepass/register")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Plus size={15} /> Register pass
          </button>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex gap-1 overflow-x-auto border-b border-slate-200 px-2">
            {TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => filter(setTab)(t.key)}
                aria-pressed={tab === t.key}
                className={`-mb-px shrink-0 border-b-2 px-3 py-3 text-sm font-semibold ${tab === t.key ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-700"}`}
              >
                {t.label}{" "}
                <span className="ml-1 tabular-nums">
                  {matching.filter(t.test).length}
                </span>
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-2 border-b border-slate-200 p-3 md:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => filter(setSearch)(e.target.value)}
                aria-label="Search passes"
                placeholder="Search by name, user code or pass ID"
                className={`${INPUT} pl-9`}
              />
            </div>
            <div className="grid grid-cols-2 gap-2 md:flex">
              <Select
                label="All departments"
                value={dept}
                onChange={filter(setDept)}
                options={namesOf(passes, "deptName")}
              />
              <Select
                label="All categories"
                value={category}
                onChange={filter(setCategory)}
                options={namesOf(passes, "category")}
              />
            </div>
          </div>

          <div
            className={`hidden gap-x-4 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-500 md:grid ${COLUMNS}`}
          >
            <span>User</span>
            <span>Department and category</span>
            <span>Pass ID</span>
            <span>Validity</span>
            <span>Status</span>
          </div>
          <ul className="divide-y divide-slate-100">
            {shown.slice(0, limit).map((p) => (
              <PassRow key={p.id} pass={p} onOpen={() => setSelected(p)} />
            ))}
          </ul>
          {!shown.length && (
            <EmptyState
              title={failed || "No mobile passes here"}
              subtitle={
                failed
                  ? "Press Refresh to try again."
                  : passes.length
                    ? "Change the search or filters."
                    : "Register a pass to see it in this list."
              }
            />
          )}
          {shown.length > limit && (
            <button
              onClick={() => setLimit((n) => n + PAGE)}
              className="w-full border-t border-slate-200 py-3 text-sm font-semibold text-blue-600 hover:bg-slate-50"
            >
              Show more ({shown.length - limit} left)
            </button>
          )}
        </section>
      </div>

      {selected && (
        <PassDetails
          pass={selected}
          onClose={close}
          onRevoked={() => {
            close();
            fetchPasses();
          }}
        />
      )}
    </div>
  );
}
