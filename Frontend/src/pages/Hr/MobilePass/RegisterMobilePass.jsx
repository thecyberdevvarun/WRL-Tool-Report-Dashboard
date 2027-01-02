import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Smartphone } from "lucide-react";
import axios from "axios";
import { baseURL } from "../../../assets/assets.js";
import GatePassHeader from "../../../components/hr/Gatepassheader.jsx";
import PassSticker from "../../../components/hr/PassSticker.jsx";

const API = `${baseURL}mobile-pass/`;
const INPUT =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 read-only:bg-slate-50";
const BTN =
  "rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-600";
const CATEGORIES = ["ITI Trainee", "Services", "Helper", "DET", "Other"];
const today = () => new Date().toLocaleDateString("en-CA"); // local YYYY-MM-DD
const errText = (e, f) => e.response?.data?.message || e.message || f;
const blank = () => ({
  category: "",
  deptHeadName: "",
  deptHeadConfirmedAt: today(),
  deptHeadRemarks: "",
  validFrom: today(),
  validTo: "",
});

const Field = ({ label, children, wide }) => (
  <label
    className={`block text-xs font-semibold text-slate-600 ${wide ? "sm:col-span-2" : ""}`}
  >
    <span className="mb-1 block">{label}</span>
    {children}
  </label>
);

export default function RegisterMobilePass() {
  const navigate = useNavigate();
  const [lookup, setLookup] = useState("");
  const [results, setResults] = useState(null);
  const [user, setUser] = useState(null);
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState(null);

  useEffect(() => {
    const q = lookup.trim();
    setResults(null);
    if (user || q.length < 2) return;
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const res = await axios.get(`${API}search-user`, {
          params: { q },
          withCredentials: true,
          timeout: 20000,
        });
        if (!stale) setResults(res.data.data || []);
      } catch (e) {
        if (!stale) toast.error(errText(e, "Unable to search users"));
      }
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [lookup, user]);

  const bind = (key) => ({
    value: form[key],
    onChange: (e) => setForm((old) => ({ ...old, [key]: e.target.value })),
    className: INPUT,
  });

  const reset = () => {
    setUser(null);
    setLookup("");
    setForm(blank());
    setCreated(null);
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!user)
      return toast.error("Please select a user from the search results");
    if (
      !form.category ||
      !form.deptHeadName.trim() ||
      !form.deptHeadConfirmedAt ||
      !form.validFrom ||
      !form.validTo
    )
      return toast.error("Please complete all required fields");
    if (form.validTo < form.validFrom)
      return toast.error("Valid To cannot be earlier than Valid From");

    setSaving(true);
    try {
      const res = await axios.post(
        `${API}register`,
        {
          ...form,
          userCode: user.userCode,
          userName: user.userName,
          deptName: user.deptName || "",
          subDeptName: user.subDeptName || "",
        },
        { withCredentials: true, timeout: 20000 },
      );
      setCreated(res.data.data);
      toast.success("Mobile pass registered");
    } catch (err) {
      toast.error(errText(err, "Unable to register mobile pass"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-100">
      <GatePassHeader
        icon={Smartphone}
        title={created ? "Mobile Pass Registered" : "Register Mobile Pass"}
        subtitle="Issue a QR code sticker"
        extra={
          <button
            onClick={() => navigate("/employee/mobilepass")}
            className={`${BTN} inline-flex items-center gap-1.5`}
          >
            <ArrowLeft size={14} /> Dashboard
          </button>
        }
      />
      <div className="flex-1 overflow-y-auto p-4">
        {created ? (
          <div className="mx-auto max-w-sm rounded-xl border border-slate-200 bg-white p-5 text-center">
            <PassSticker pass={created} />
            <button onClick={reset} className={`${BTN} mt-3`}>
              Register another
            </button>
          </div>
        ) : (
          <form
            onSubmit={submit}
            className="mx-auto grid max-w-3xl gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-2"
          >
            <p className="rounded-lg bg-blue-50 p-3 text-xs text-blue-700 sm:col-span-2">
              Verify the Department Head's physical approval before registering.
            </p>
            <div className="sm:col-span-2">
              <Field label="Find user *">
                <input
                  value={lookup}
                  onChange={(e) => {
                    setLookup(e.target.value);
                    setUser(null);
                  }}
                  placeholder="Search by user code or name"
                  className={INPUT}
                />
              </Field>
              {results && (
                <div className="mt-1 max-h-56 overflow-y-auto rounded-lg border border-slate-200 text-xs">
                  {!results.length && (
                    <p className="p-3 text-slate-500">
                      No matching user found.
                    </p>
                  )}
                  {results.map((u, i) => (
                    <button
                      type="button"
                      key={`${u.userCode}-${i}`}
                      onClick={() => {
                        setUser(u);
                        setLookup(`${u.userCode} - ${u.userName}`);
                      }}
                      className="block w-full border-b border-slate-100 px-3 py-2 text-left hover:bg-blue-50"
                    >
                      <b>{u.userName}</b> ({u.userCode}) {u.deptName}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <Field label="Department">
              <input readOnly value={user?.deptName || ""} className={INPUT} />
            </Field>
            <Field label="Sub department">
              <input
                readOnly
                value={user?.subDeptName || ""}
                className={INPUT}
              />
            </Field>
            <Field label="User category *" wide>
              <select {...bind("category")}>
                <option value="">Select category</option>
                {CATEGORIES.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
            <Field label="Department Head name *">
              <input {...bind("deptHeadName")} />
            </Field>
            <Field label="Confirmation date *">
              <input type="date" {...bind("deptHeadConfirmedAt")} />
            </Field>
            <Field label="Remarks" wide>
              <textarea rows={2} maxLength={500} {...bind("deptHeadRemarks")} />
            </Field>
            <Field label="Valid from *">
              <input type="date" min={today()} {...bind("validFrom")} />
            </Field>
            <Field label="Valid to *">
              <input type="date" min={form.validFrom} {...bind("validTo")} />
            </Field>
            <button
              disabled={saving}
              className="rounded-lg bg-blue-600 py-2.5 text-sm font-bold text-white disabled:opacity-60 sm:col-span-2"
            >
              {saving ? "Registering…" : "Register Mobile Pass"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
