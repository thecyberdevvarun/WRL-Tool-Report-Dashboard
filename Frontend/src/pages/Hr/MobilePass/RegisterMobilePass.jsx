import { useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import Barcode from "react-barcode";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Search,
  UserRound,
  Building2,
  BadgeCheck,
  Smartphone,
  CalendarDays,
  ClipboardCheck,
  ChevronDown,
  CheckCircle2,
  Printer,
  RotateCcw,
} from "lucide-react";
import axios from "axios";
import { baseURL } from "../../../assets/assets.js";

const MOBILE_PASS_API = `${baseURL}mobile-pass/`;
const getApiError = (error, fallback = "Something went wrong") =>
  error?.response?.data?.message ||
  error?.response?.data?.error ||
  error?.message ||
  fallback;
const unwrapApiData = (response) => {
  const body = response?.data;
  return body && Object.prototype.hasOwnProperty.call(body, "data")
    ? body.data
    : body;
};
import GatePassHeader from "../../../components/hr/Gatepassheader.jsx";

const INPUT =
  "w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50 disabled:text-slate-400";
const LABEL =
  "mb-1.5 block text-[10px] font-bold uppercase tracking-widest text-slate-500";
const CATEGORIES = ["ITI Trainee", "Services", "Helper", "DET", "Other"];
const SHIFTS = ["DAY", "NIGHT", "DAY/NIGHT"];
const today = () => new Date().toISOString().slice(0, 10);

function Field({ label, required, children, hint }) {
  return (
    <div className="min-w-0">
      <label className={LABEL}>
        {label}
        {required && <span className="ml-1 text-red-500">*</span>}
      </label>
      {children}
      {hint && <p className="mt-1 text-[10px] text-slate-400">{hint}</p>}
    </div>
  );
}
function Section({ icon: Icon, title, subtitle, children }) {
  return (
    <section className="overflow-visible rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
          <Icon size={16} />
        </div>
        <div>
          <h2 className="text-sm font-bold text-slate-700">{title}</h2>
          {subtitle && (
            <p className="mt-0.5 text-[11px] text-slate-400">{subtitle}</p>
          )}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 sm:p-5">
        {children}
      </div>
    </section>
  );
}

function UserLookup({ value, onChange, onSelect, selected }) {
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const q = value.trim();
    if (q.length < 2 || selected) {
      setResults([]);
      setOpen(false);
      return;
    }
    const timer = setTimeout(async () => {
      setBusy(true);
      try {
        const response = await axios.get(`${MOBILE_PASS_API}search-user`, {
          params: { q: q.trim() },
          withCredentials: true,
          timeout: 20000,
        });
        const data = unwrapApiData(response);
        if (!Array.isArray(data))
          throw new Error(
            "Invalid user search API response. Expected an array.",
          );
        setResults(data);
        setOpen(true);
      } catch (error) {
        setResults([]);
        setOpen(false);
        toast.error(getApiError(error, "Unable to search users"));
      } finally {
        setBusy(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [value, selected]);
  useEffect(() => {
    const close = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  return (
    <div ref={ref} className="relative">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onFocus={() => results.length && setOpen(true)}
          placeholder="Search by user code or name…"
          className={INPUT + " pl-9 pr-10"}
        />
        {busy && (
          <span className="absolute right-3 top-1/2 h-4 w-4 animate-spin rounded-full border-2 border-blue-500 border-t-transparent" />
        )}
      </div>
      {open && results.length > 0 && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl">
          {results.map((u, i) => (
            <button
              type="button"
              key={`${u.userCode}-${i}`}
              onClick={() => {
                onSelect(u);
                setOpen(false);
              }}
              className="flex w-full items-start gap-3 border-b border-slate-100 px-3 py-2.5 text-left last:border-0 hover:bg-blue-50"
            >
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600">
                <UserRound size={15} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-slate-700">
                  {u.userName}
                </p>
                <p className="mt-0.5 text-[10px] text-slate-400">
                  {u.userCode} · {u.deptName || "Department not available"}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}
      {open && !busy && value.trim().length >= 2 && results.length === 0 && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 rounded-lg border border-slate-200 bg-white px-3 py-3 text-xs text-slate-500 shadow-lg">
          No matching user found.
        </div>
      )}
    </div>
  );
}

function BarcodeSuccess({ pass, onDashboard, onAnother }) {
  const print = () => {
    const node = document.getElementById("mobile-pass-register-barcode");
    if (!node) return toast.error("Barcode is not ready");
    const safe = (v) =>
      String(v ?? "").replace(
        /[&<>"']/g,
        (c) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
          })[c],
      );
    const win = window.open("", "_blank", "width=520,height=520");
    if (!win) return toast.error("Please allow pop-ups to print the sticker");
    win.document.write(
      `<!doctype html><html><head><title>Mobile Pass Sticker</title><style>body{font-family:Arial,sans-serif;text-align:center;padding:20px;color:#111}.sticker{width:340px;margin:auto;border:1px solid #ddd;padding:18px;border-radius:8px}.brand{font-size:12px;font-weight:bold;letter-spacing:1px}.name{font-size:16px;font-weight:bold;margin:12px 0 4px}.meta{font-size:11px;color:#555;margin:4px}.barcode{margin:12px auto}</style></head><body><div class="sticker"><div class="brand">WESTERN REFRIGERATION · MOBILE PASS</div><div class="name">${safe(pass.userName)}</div><div class="meta">User Code: ${safe(pass.userCode)}</div><div class="meta">Pass ID: ${safe(pass.passCode)}</div><div class="barcode">${node.outerHTML}</div><div class="meta">Present this sticker with the registered device</div></div><script>window.onload=()=>{window.print();window.close()}</script></body></html>`,
    );
    win.document.close();
  };
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-slate-100">
      <GatePassHeader
        icon={BadgeCheck}
        title="Mobile Pass Registered"
        subtitle="Registration completed successfully"
      />
      <div className="flex-1 overflow-y-auto p-3 sm:p-5">
        <div className="mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
              <CheckCircle2 size={26} />
            </div>
            <h2 className="mt-3 text-lg font-bold text-slate-800">
              Pass created successfully
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Print and attach this unique barcode sticker to the registered
              mobile device.
            </p>
          </div>
          <div className="mx-auto mt-5 max-w-sm rounded-xl border border-dashed border-slate-300 bg-white p-4 text-center">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
              Mobile Pass Sticker
            </p>
            <p className="mt-3 text-sm font-bold text-slate-800">
              {pass.userName}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {pass.userCode} · {pass.passCode}
            </p>
            <div
              id="mobile-pass-register-barcode"
              className="mt-3 flex justify-center overflow-hidden"
            >
              <Barcode
                value={pass.barcodeValue}
                width={1.8}
                height={65}
                fontSize={12}
                margin={4}
              />
            </div>
            <p className="mt-1 break-all text-[10px] text-slate-400">
              {pass.barcodeValue}
            </p>
          </div>
          <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
            <button
              onClick={print}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-700"
            >
              <Printer size={15} />
              Print Barcode Sticker
            </button>
            <button
              onClick={onDashboard}
              className="rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Go to Dashboard
            </button>
            <button
              onClick={onAnother}
              className="rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Register Another
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function RegisterMobilePass() {
  const navigate = useNavigate();
  const [lookup, setLookup] = useState("");
  const [user, setUser] = useState(null);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState(null);
  const [form, setForm] = useState({
    category: "",
    shift: "",
    deptHeadName: "",
    deptHeadConfirmedAt: today(),
    deptHeadRemarks: "",
    mobileBrand: "",
    mobileModel: "",
    mobileLast4: "",
    validFrom: today(),
    validTo: "",
  });
  const set = (key, value) => setForm((old) => ({ ...old, [key]: value }));
  const chooseUser = (u) => {
    setUser(u);
    setLookup(`${u.userCode} - ${u.userName}`);
  };
  const reset = () => {
    setUser(null);
    setLookup("");
    setForm({
      category: "",
      shift: "",
      deptHeadName: "",
      deptHeadConfirmedAt: today(),
      deptHeadRemarks: "",
      mobileBrand: "",
      mobileModel: "",
      mobileLast4: "",
      validFrom: today(),
      validTo: "",
    });
    setCreated(null);
  };
  const submit = async (e) => {
    e.preventDefault();
    if (!user)
      return toast.error("Please select a user from the search results");
    if (
      !form.category ||
      !form.shift ||
      !form.deptHeadName.trim() ||
      !form.deptHeadConfirmedAt ||
      !form.mobileBrand.trim() ||
      !form.mobileModel.trim() ||
      !form.validFrom ||
      !form.validTo
    )
      return toast.error("Please complete all required fields");
    if (form.mobileLast4 && !/^\d{4}$/.test(form.mobileLast4))
      return toast.error(
        "Mobile last 4 digits must contain exactly four numbers",
      );
    if (form.validTo < form.validFrom)
      return toast.error("Valid To cannot be earlier than Valid From");
    setSaving(true);
    try {
      const payload = {
        userCode: user.userCode,
        userName: user.userName,
        deptName: user.deptName || "",
        subDeptName: user.subDeptName || "",
        category: form.category,
        shift: form.shift,
        deptHeadName: form.deptHeadName.trim(),
        deptHeadConfirmedAt: form.deptHeadConfirmedAt,
        deptHeadRemarks: form.deptHeadRemarks.trim(),
        mobileBrand: form.mobileBrand.trim(),
        mobileModel: form.mobileModel.trim(),
        mobileLast4: form.mobileLast4.trim(),
        validFrom: form.validFrom,
        validTo: form.validTo,
      };
      const response = await axios.post(`${MOBILE_PASS_API}register`, payload, {
        withCredentials: true,
        timeout: 20000,
      });
      const data = unwrapApiData(response);
      if (!data || typeof data !== "object" || !data.barcodeValue)
        throw new Error("Registration API did not return barcodeValue.");
      setCreated({
        ...data,
        userName: data.userName || user.userName,
        userCode: data.userCode || user.userCode,
        passCode: data.passCode || data.passId || "",
      });
      toast.success("Mobile pass registered successfully");
    } catch (error) {
      toast.error(getApiError(error, "Unable to register mobile pass"));
    } finally {
      setSaving(false);
    }
  };

  if (created)
    return (
      <BarcodeSuccess
        pass={created}
        onDashboard={() => navigate("/employee/mobilepass")}
        onAnother={reset}
      />
    );
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-slate-100">
      <GatePassHeader
        icon={Smartphone}
        title="Register Mobile Pass"
        subtitle="Register a user’s mobile device and issue a barcode sticker"
        extra={
          <button
            onClick={() => navigate("/employee/mobilepass")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            <ArrowLeft size={14} />
            Dashboard
          </button>
        }
      />
      <form onSubmit={submit} className="flex-1 overflow-y-auto p-3 sm:p-4">
        <div className="mx-auto flex max-w-5xl flex-col gap-3">
          <div className="rounded-xl border border-blue-100 bg-blue-50/70 px-4 py-3">
            <div className="flex items-start gap-2.5">
              <ClipboardCheck
                size={17}
                className="mt-0.5 shrink-0 text-blue-600"
              />
              <div>
                <p className="text-xs font-bold text-blue-800">
                  Before registration
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-blue-700">
                  Verify that the user has received physical approval from their
                  Department Head. EHS registration and barcode issuance are
                  completed after verification.
                </p>
              </div>
            </div>
          </div>
          <Section
            icon={UserRound}
            title="User Details"
            subtitle="Search and select the user from the CLMS directory"
          >
            <div className="sm:col-span-2">
              <Field label="Find User" required>
                <UserLookup
                  value={lookup}
                  onChange={(v) => {
                    setLookup(v);
                    setUser(null);
                  }}
                  onSelect={chooseUser}
                  selected={!!user}
                />
              </Field>
            </div>
            {user && (
              <div className="sm:col-span-2 grid grid-cols-1 gap-2 rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 sm:grid-cols-3">
                <div>
                  <p className="text-[9px] font-bold uppercase tracking-wide text-slate-400">
                    User Code
                  </p>
                  <p className="mt-1 text-xs font-bold text-slate-700">
                    {user.userCode}
                  </p>
                </div>
                <div>
                  <p className="text-[9px] font-bold uppercase tracking-wide text-slate-400">
                    User Name
                  </p>
                  <p className="mt-1 text-xs font-bold text-slate-700">
                    {user.userName}
                  </p>
                </div>
                <div>
                  <p className="text-[9px] font-bold uppercase tracking-wide text-slate-400">
                    Department
                  </p>
                  <p className="mt-1 text-xs font-bold text-slate-700">
                    {user.deptName || "—"}
                  </p>
                </div>
              </div>
            )}
            <Field label="Sub Department">
              <input
                value={user?.subDeptName || ""}
                readOnly
                placeholder="Auto-filled from CLMS"
                className={INPUT + " bg-slate-50"}
              />
            </Field>
            <Field label="User Category" required>
              <div className="relative">
                <select
                  value={form.category}
                  onChange={(e) => set("category", e.target.value)}
                  className={INPUT + " appearance-none pr-9"}
                >
                  <option value="">Select category</option>
                  {CATEGORIES.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
                <ChevronDown
                  size={15}
                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                />
              </div>
            </Field>
            <Field label="Shift" required>
              <div className="relative">
                <select
                  value={form.shift}
                  onChange={(e) => set("shift", e.target.value)}
                  className={INPUT + " appearance-none pr-9"}
                >
                  <option value="">Select shift</option>
                  {SHIFTS.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
                <ChevronDown
                  size={15}
                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                />
              </div>
            </Field>
          </Section>
          <Section
            icon={BadgeCheck}
            title="Department Head Confirmation"
            subtitle="Record the physical approval verified by EHS"
          >
            <Field label="Department Head Name" required>
              <input
                value={form.deptHeadName}
                onChange={(e) => set("deptHeadName", e.target.value)}
                placeholder="Enter Department Head name"
                className={INPUT}
              />
            </Field>
            <Field label="Confirmation Date" required>
              <input
                type="date"
                value={form.deptHeadConfirmedAt}
                onChange={(e) => set("deptHeadConfirmedAt", e.target.value)}
                className={INPUT}
              />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Remarks">
                <textarea
                  value={form.deptHeadRemarks}
                  onChange={(e) => set("deptHeadRemarks", e.target.value)}
                  rows={2}
                  maxLength={500}
                  placeholder="Optional approval remarks"
                  className={INPUT + " resize-y"}
                />
              </Field>
            </div>
          </Section>
          <Section
            icon={Smartphone}
            title="Mobile Device Details"
            subtitle="Capture the device that will carry the issued barcode sticker"
          >
            <Field label="Mobile Brand" required>
              <input
                value={form.mobileBrand}
                onChange={(e) => set("mobileBrand", e.target.value)}
                placeholder="e.g. Samsung, Apple, Vivo"
                className={INPUT}
              />
            </Field>
            <Field label="Mobile Model" required>
              <input
                value={form.mobileModel}
                onChange={(e) => set("mobileModel", e.target.value)}
                placeholder="Enter device model"
                className={INPUT}
              />
            </Field>
            <Field
              label="Mobile Number — Last 4 Digits"
              hint="Optional. Do not enter the complete mobile number."
            >
              <input
                inputMode="numeric"
                maxLength={4}
                value={form.mobileLast4}
                onChange={(e) =>
                  set(
                    "mobileLast4",
                    e.target.value.replace(/\D/g, "").slice(0, 4),
                  )
                }
                placeholder="0000"
                className={INPUT}
              />
            </Field>
          </Section>
          <Section
            icon={CalendarDays}
            title="Pass Validity"
            subtitle="Set the validity period for this mobile pass"
          >
            <Field label="Valid From" required>
              <input
                type="date"
                min={today()}
                value={form.validFrom}
                onChange={(e) => set("validFrom", e.target.value)}
                className={INPUT}
              />
            </Field>
            <Field label="Valid To" required>
              <input
                type="date"
                min={form.validFrom || today()}
                value={form.validTo}
                onChange={(e) => set("validTo", e.target.value)}
                className={INPUT}
              />
            </Field>
          </Section>
          <div className="sticky bottom-0 z-10 -mx-3 border-t border-slate-200 bg-slate-100/95 px-3 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
            <div className="flex flex-col-reverse justify-end gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => navigate("/employee/mobilepass")}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? (
                  <>
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    Registering…
                  </>
                ) : (
                  <>
                    <BadgeCheck size={15} />
                    Register Mobile Pass
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
