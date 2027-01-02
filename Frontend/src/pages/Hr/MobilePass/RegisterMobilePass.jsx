import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Search, Smartphone, X } from "lucide-react";
import axios from "axios";
import { baseURL } from "../../../assets/assets.js";
import GatePassHeader from "../../../components/Hr/Gatepassheader.jsx";
import { Avatar } from "../../../components/Hr/Gatepassui.jsx";
import PassPrinter from "../../../components/Hr/PassPrinter.jsx";
import PassSticker from "../../../components/Hr/PassSticker.jsx";

const API = `${baseURL}mobile-pass/`;
const OPTIONS = { withCredentials: true, timeout: 20000 };
const LIMIT = 20; // the server returns at most 20 users per search
const INPUT =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";
const BTN =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50";
const CARD = "rounded-xl border border-slate-200 bg-white p-4";
const CATEGORIES = ["ITI Trainee", "Services", "Helper", "DET", "Other"];
const today = () => new Date().toLocaleDateString("en-CA"); // local YYYY-MM-DD
const dateText = (v) =>
  v ? String(v).slice(0, 10).split("-").reverse().join("-") : "no end date";
const errText = (e, f) => e.response?.data?.message || e.message || f;
const blank = () => ({
  category: "", // only for users without a category in CLMS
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

function UserList({ selected, onToggle, onAddAll, passes, disabled }) {
  const [search, setSearch] = useState("");
  const [users, setUsers] = useState([]);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState("");
  const q = search.trim();

  useEffect(() => {
    if (q.length === 1) return undefined; // the server needs at least 2 characters
    let stale = false;
    const timer = setTimeout(async () => {
      setBusy(true);
      try {
        // The server matches the start of a name or code. "%" also finds it in
        // the middle, and "%%" alone returns the newest users.
        const res = await axios.get(`${API}search-user`, {
          ...OPTIONS,
          params: { q: q ? `%${q}` : "%%" },
        });
        if (stale) return;
        setUsers(res.data.data || []);
        setFailed("");
      } catch (e) {
        if (stale) return;
        setUsers([]);
        setFailed(errText(e, "Unable to load users"));
      } finally {
        if (!stale) setBusy(false);
      }
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [q]);

  const canSelect = (u) => u.userCode && u.deptName && !passes[u.userCode];
  const addable = users.filter((u) => canSelect(u) && !selected[u.userCode]);
  const hint =
    q.length === 1
      ? "Type at least 2 letters"
      : !q
        ? "Newest users. Search to find anyone else."
        : users.length === LIMIT
          ? `First ${LIMIT} matches. Type more to narrow the list.`
          : `${users.length} found`;

  return (
    <section className={`${CARD} flex min-h-0 flex-col lg:h-full`}>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search users"
          placeholder="Search by user code or name"
          className={`${INPUT} pl-9`}
        />
      </div>
      <div className="my-2 flex min-h-8 items-center justify-between gap-2 text-xs text-slate-500">
        <span>{busy ? "Loading…" : hint}</span>
        {addable.length > 0 && (
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => onAddAll(addable)}
            className="shrink-0 font-semibold text-blue-600 hover:underline disabled:opacity-50"
          >
            Select these {addable.length}
          </button>
        )}
      </div>
      <div className="max-h-96 min-h-40 flex-1 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 lg:max-h-none">
        {users.map((u, i) => {
          const pass = passes[u.userCode];
          const checked = !!selected[u.userCode];
          const allowed = canSelect(u);
          return (
            <label
              key={`${u.userCode}-${i}`}
              className={`flex items-center gap-3 px-3 py-2 ${checked ? "bg-blue-50" : ""} ${allowed ? "cursor-pointer hover:bg-slate-50" : "cursor-not-allowed"}`}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled || !allowed}
                onChange={() => onToggle(u)}
                className="h-4 w-4 shrink-0 accent-blue-600"
              />
              {/* No zoom here: a click on the photo ticks the user. */}
              <span className="pointer-events-none">
                <Avatar name={u.userName} empCode={u.userCode} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-slate-700">
                  {u.userName}
                </span>
                <span className="block truncate text-xs text-slate-500">
                  {[
                    u.userCode || "no user code in CLMS",
                    u.deptName || "no department in CLMS",
                    u.category,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </span>
                {pass && (
                  <span className="mt-0.5 block text-xs font-semibold text-emerald-700">
                    Has pass to {dateText(pass.validTo)}
                  </span>
                )}
              </span>
            </label>
          );
        })}
        {!users.length && !busy && (
          <p className="px-3 py-10 text-center text-xs text-slate-500">
            {failed || "No matching user found."}
          </p>
        )}
      </div>
    </section>
  );
}

function Result({ created, failed, onMore }) {
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3">
      <div className={`${CARD} flex flex-wrap items-center gap-2`}>
        <p className="mr-auto text-sm font-bold text-slate-700">
          {created.length} registered
          {failed.length > 0 && `, ${failed.length} not registered`}
        </p>
        <button onClick={onMore} className={BTN}>
          {failed.length ? "Go back to the others" : "Register more"}
        </button>
      </div>
      <div className={CARD}>
        <PassPrinter passes={created} />
      </div>
      {failed.length > 0 && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <p className="font-bold">Not registered</p>
          <ul className="mt-1 space-y-1">
            {failed.map((f) => (
              <li key={f.user.userCode}>
                {f.user.userName} ({f.user.userCode}): {f.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {created.map((pass) => (
          <div key={pass.id} className={CARD}>
            <PassSticker pass={pass} />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function RegisterMobilePass() {
  const navigate = useNavigate();
  const [selected, setSelected] = useState({}); // user by user code
  const [passes, setPasses] = useState({}); // active pass by user code
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(0); // number of the pass being made
  const [result, setResult] = useState(null);

  const people = Object.values(selected);
  const departments = new Set(people.map((u) => u.deptName)).size;
  const noCategory = people.filter((u) => !u.category);

  const loadPasses = useCallback(
    () =>
      axios
        .get(`${API}list`, { ...OPTIONS, params: { status: "Active" } })
        .then((res) =>
          setPasses(
            Object.fromEntries(
              (res.data.data || []).map((p) => [p.userCode, p]),
            ),
          ),
        )
        .catch(() => {}), // only a hint; the server refuses a second active pass
    [],
  );
  useEffect(() => {
    loadPasses();
  }, [loadPasses]);

  const toggle = (u) =>
    setSelected((old) => {
      const { [u.userCode]: found, ...rest } = old;
      return found ? rest : { ...old, [u.userCode]: u };
    });
  const addAll = (users) =>
    setSelected((old) => ({
      ...old,
      ...Object.fromEntries(users.map((u) => [u.userCode, u])),
    }));
  const bind = (key) => ({
    value: form[key],
    disabled: !!saving,
    onChange: (e) => setForm((old) => ({ ...old, [key]: e.target.value })),
    className: INPUT,
  });

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!people.length) return toast.error("Select at least one user");
    if (
      (noCategory.length && !form.category) ||
      !form.deptHeadName.trim() ||
      !form.deptHeadConfirmedAt ||
      !form.validFrom ||
      !form.validTo
    )
      return toast.error("Please complete all required fields");
    if (form.validTo < form.validFrom)
      return toast.error("Valid To cannot be earlier than Valid From");

    const created = [];
    const failed = [];
    // One at a time, so one refusal does not stop the others.
    for (const user of people) {
      setSaving(created.length + failed.length + 1);
      try {
        const res = await axios.post(
          `${API}register`,
          {
            ...form,
            category: user.category || form.category,
            userCode: user.userCode,
            userName: user.userName,
            deptName: user.deptName,
            subDeptName: user.subDeptName || "",
          },
          OPTIONS,
        );
        created.push(res.data.data);
      } catch (err) {
        failed.push({ user, reason: errText(err, "Unable to register") });
      }
    }
    setSaving(0);
    setSelected(
      Object.fromEntries(failed.map((f) => [f.user.userCode, f.user])),
    );
    loadPasses();
    if (created.length) setResult({ created, failed });
    else
      toast.error(
        failed.map((f) => `${f.user.userName}: ${f.reason}`).join("\n"),
        { duration: 8000 },
      );
  };

  const more = () => {
    if (!result.failed.length) setForm(blank());
    setResult(null);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-100">
      <GatePassHeader
        icon={Smartphone}
        title={result ? "Mobile Passes Registered" : "Register Mobile Pass"}
        subtitle="Select one or more users and issue QR code stickers"
        extra={
          <button
            onClick={() => navigate("/employee/mobilepass")}
            disabled={!!saving}
            className={BTN}
          >
            <ArrowLeft size={14} /> Dashboard
          </button>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        {result ? (
          <Result {...result} onMore={more} />
        ) : (
          <div className="grid gap-3 lg:h-full lg:min-h-[34rem] lg:grid-cols-2">
            <UserList
              selected={selected}
              onToggle={toggle}
              onAddAll={addAll}
              passes={passes}
              disabled={!!saving}
            />
            <form
              onSubmit={submit}
              className={`${CARD} flex min-h-0 flex-col gap-4 lg:h-full lg:overflow-y-auto`}
            >
              <div>
                <div className="flex items-center justify-between text-sm font-bold text-slate-700">
                  <h2>
                    {people.length
                      ? `${people.length} selected`
                      : "No users selected"}
                  </h2>
                  {people.length > 0 && (
                    <button
                      type="button"
                      disabled={!!saving}
                      onClick={() => setSelected({})}
                      className="text-xs font-semibold text-blue-600 hover:underline disabled:opacity-50"
                    >
                      Clear all
                    </button>
                  )}
                </div>
                {people.length ? (
                  <div className="mt-2 max-h-56 overflow-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-slate-50 text-slate-500">
                        <tr>
                          <th className="px-3 py-2 font-semibold">User</th>
                          <th className="px-3 py-2 font-semibold">
                            Department
                          </th>
                          <th className="px-3 py-2 font-semibold">Category</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-700">
                        {people.map((u) => (
                          <tr key={u.userCode}>
                            <td className="px-3 py-2">
                              <span className="block font-semibold">
                                {u.userName}
                              </span>
                              <span className="text-slate-500">
                                {u.userCode}
                              </span>
                            </td>
                            <td className="px-3 py-2">{u.deptName}</td>
                            <td className="px-3 py-2">
                              {u.category || form.category || (
                                <span className="text-amber-700">
                                  Select below
                                </span>
                              )}
                            </td>
                            <td className="pr-2 text-right">
                              <button
                                type="button"
                                disabled={!!saving}
                                onClick={() => toggle(u)}
                                aria-label={`Remove ${u.userName}`}
                                className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100"
                              >
                                <X size={14} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">
                    Tick users in the list. They stay selected while you search
                    for more.
                  </p>
                )}
              </div>

              <div className="grid gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2">
                <p className="text-xs text-slate-500 sm:col-span-2">
                  The details below are saved for every selected user. Verify
                  the Department Head's physical approval first.
                </p>
                {departments > 1 && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-800 sm:col-span-2">
                    The selected users are from {departments} departments. Check
                    that one Department Head approved all of them.
                  </p>
                )}
                <Field label="Department Head name *">
                  <input {...bind("deptHeadName")} />
                </Field>
                <Field label="Confirmation date *">
                  <input type="date" {...bind("deptHeadConfirmedAt")} />
                </Field>
                <Field label="Valid from *">
                  <input type="date" min={today()} {...bind("validFrom")} />
                </Field>
                <Field label="Valid to *">
                  <input
                    type="date"
                    min={form.validFrom}
                    {...bind("validTo")}
                  />
                </Field>
                {noCategory.length > 0 && (
                  <Field
                    label={
                      noCategory.length === people.length
                        ? "User category *"
                        : `Category for ${noCategory.map((u) => u.userName).join(", ")} (not set in CLMS) *`
                    }
                    wide
                  >
                    <select {...bind("category")}>
                      <option value="">Select category</option>
                      {CATEGORIES.map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </Field>
                )}
                <Field label="Remarks" wide>
                  <textarea
                    rows={2}
                    maxLength={500}
                    {...bind("deptHeadRemarks")}
                  />
                </Field>
              </div>
              <button
                disabled={!!saving || !people.length}
                className="mt-auto shrink-0 rounded-lg bg-blue-600 py-3 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {saving
                  ? `Registering ${saving} of ${people.length}…`
                  : people.length > 1
                    ? `Register ${people.length} passes`
                    : "Register pass"}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
