import { useEffect, useRef, useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import { baseURL } from "../../assets/assets";
import { formatISODateString } from "../../utils/dateUtils";
import VehicleGroupList from "../../components/vehicle-management/VehicleGroupList";
import VehicleQuickRange from "../../components/vehicle-management/VehicleQuickRange";

const TABS = [
  ["loading", "Loading"],
  ["unloading", "Unloading"],
  ["scrap", "Scrap"],
];
const INPUT = { t: "text", n: "number", d: "date", dt: "datetime-local" };
const CUT = { d: 10, dt: 16 };
const BOX =
  "w-full p-2 border border-gray-300 rounded-lg text-sm bg-white text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-400";
const BTN =
  "px-4 py-2 text-white text-sm font-semibold rounded-lg shadow-md transition cursor-pointer disabled:opacity-50";
const today = () =>
  new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const expired = (v) => v && /^\d{4}-/.test(v) && v.slice(0, 10) < today();

const VehicleRegister = () => {
  const [type, setType] = useState("loading");
  const [range, setRange] = useState({
    key: "today",
    from: today(),
    to: today(),
  });
  const [fields, setFields] = useState([]);
  const [autoSr, setAutoSr] = useState(false);
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState({});
  const [editId, setEditId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [addingFor, setAddingFor] = useState(null);
  const formRef = useRef(null);
  const autoKeys = useRef(new Set()); // fields filled automatically (so they can be replaced or cleared)
  const lastLookup = useRef("");

  const load = async () => {
    try {
      const res = await axios.get(`${baseURL}vehicle/${type}`, {
        params: { from: range.from, to: range.to },
      });
      setFields(res.data.fields);
      setAutoSr(res.data.autoSr);
      setRows(res.data.data);
    } catch {
      toast.error("Failed to fetch vehicle entries");
    }
  };

  const reset = () => {
    setForm({});
    setEditId(null);
    setAddingFor(null);
    autoKeys.current.clear();
    lastLookup.current = "";
  };
  useEffect(() => {
    reset();
    setRows([]);
    setFields([]);
  }, [type]);
  useEffect(() => {
    load();
  }, [type, range]);

  const run = async (request) => {
    setBusy(true);
    try {
      const res = await request();
      toast.success(res.data.message);
      await load();
      return res;
    } catch (error) {
      toast.error(error.response?.data?.message || "Something went wrong");
      return false;
    } finally {
      setBusy(false);
    }
  };

  // Vehicle number typed: load its last details; the guard checks and corrects them before saving
  const autofill = async (vehicleNo) => {
    const v = vehicleNo.trim();
    if (!v || editId || addingFor || lastLookup.current === `${type}|${v}`)
      return;
    lastLookup.current = `${type}|${v}`;
    try {
      const res = await axios.get(`${baseURL}vehicle/lookup`, {
        params: { type, vehicleNo: v },
      });
      const found = res.data.data || {};
      setForm((cur) => {
        const next = { ...cur };
        autoKeys.current.forEach((k) => {
          if (!(k in found)) next[k] = "";
        }); // details of the previous vehicle
        Object.entries(found).forEach(([k, val]) => {
          if (next[k] && !autoKeys.current.has(k)) return; // never overwrite what the guard typed
          next[k] =
            fields.find((f) => f.key === k)?.type === "d"
              ? String(val).slice(0, 10)
              : val;
          autoKeys.current.add(k);
        });
        return next;
      });
      if (Object.keys(found).length)
        toast.success(
          "Previous details loaded. Please check and update if needed.",
        );
    } catch {
      /* lookup is only a convenience, the guard can still type everything */
    }
  };

  const toTop = () =>
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });

  // Next material of the same vehicle: keep vehicle details, clear the material and its weights
  const nextLine = (src, inTime) => {
    const next = { ...src, InTime: inTime };
    [
      "Material",
      "MaterialCode",
      "MaterialName",
      "SlipNo",
      "GrossWeight",
      "InvoiceQty",
    ].forEach((k) => delete next[k]);
    if (type === "scrap")
      next.TareWeight = src.GrossWeight || src.TareWeight || "";
    return next;
  };

  const handleSave = async (e, another = false) => {
    e?.preventDefault();
    if (another && !formRef.current.reportValidity()) return;
    const res = await run(() =>
      editId
        ? axios.put(`${baseURL}vehicle/${type}/${editId}`, form)
        : axios.post(`${baseURL}vehicle/${type}`, form),
    );
    if (!res) return;
    if (!another) return reset();
    setForm(nextLine(form, res.data.data?.inTime || form.InTime));
    setEditId(null);
    setAddingFor(form.VehicleNo);
    toTop();
  };

  const toForm = (row) =>
    Object.fromEntries(
      fields.map((f) => [
        f.key,
        row[f.key] == null
          ? ""
          : CUT[f.type]
            ? String(row[f.key]).slice(0, CUT[f.type])
            : row[f.key],
      ]),
    );

  const edit = (row) => {
    setForm({ ...toForm(row), InTime: row.InTime });
    setEditId(row.Id);
    setAddingFor(null);
    toTop();
  };

  const addMaterial = (row) => {
    setForm(nextLine({ ...toForm(row), InTime: row.InTime }, row.InTime));
    setEditId(null);
    setAddingFor(row.VehicleNo);
    toTop();
  };

  const saved = rows.filter((r) => r.VehicleNo === addingFor && !r.OutTime);
  const shown = rows.filter((r) =>
    `${r.SrNo ?? ""} ${r.VehicleNo} ${r.DriverName} ${r.PartyName || r.TransportName || ""}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  const inside = new Set(rows.filter((r) => !r.OutTime).map((r) => r.VehicleNo))
    .size;
  const cell = (row, f) => {
    const v = row[f.key];
    if (v == null || v === "") return "—";
    if (f.type === "dt") return formatISODateString(v);
    return f.type === "d" ? String(v).slice(0, 10) : v;
  };

  return (
    <div className="h-full overflow-y-auto bg-gray-100 p-4 max-w-full">
      <h1 className="text-3xl font-bold text-center mb-4 text-gray-800">
        Vehicle Entry
      </h1>

      <div className="flex flex-wrap items-center gap-3 mb-4">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            onClick={() => setType(key)}
            className={`${BTN} ${type === key ? "bg-blue-500" : "bg-gray-400 hover:bg-gray-500"}`}
          >
            {label}
          </button>
        ))}
        <span className="text-sm font-semibold text-green-700">
          Vehicles inside: {inside}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <VehicleQuickRange
            active={range.key}
            onPick={(key, from, to) => setRange({ key, from, to })}
          />
        </div>
      </div>

      <form
        ref={formRef}
        onSubmit={handleSave}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.target.tagName !== "INPUT") return;
          e.preventDefault();
          if (e.target.name === "VehicleNo") autofill(e.target.value);
        }}
        className="bg-white shadow-md rounded-lg p-6 mb-4"
      >
        {addingFor && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-800">
            <span>
              Adding another material for <b>{addingFor}</b> · {saved.length}{" "}
              line(s) saved
              {type === "scrap" &&
                ` · Net so far ${saved.reduce((sum, r) => sum + (Number(r.NetWeight) || 0), 0)} Kg`}
              . Enter the next material
              {type === "scrap" ? " and its weights" : ""}.
            </span>
            <button
              type="button"
              onClick={reset}
              className="font-semibold text-blue-700 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          {fields.map((f) => (
            <label key={f.key} className="text-sm font-semibold text-gray-700">
              {f.label}
              <input
                name={f.key}
                type={INPUT[f.type]}
                step={f.type === "n" ? "0.01" : undefined}
                required={f.key === "VehicleNo"}
                value={form[f.key] ?? ""}
                className={BOX}
                onChange={(e) => {
                  autoKeys.current.delete(f.key);
                  setForm({
                    ...form,
                    [f.key]:
                      f.key === "VehicleNo"
                        ? e.target.value.toUpperCase()
                        : e.target.value,
                  });
                }}
                onBlur={
                  f.key === "VehicleNo"
                    ? (e) => autofill(e.target.value)
                    : undefined
                }
              />
              {(f.key === "PucDate" || f.key === "InsuranceDate") &&
                expired(form[f.key]) && (
                  <span className="text-xs text-red-500">Expired</span>
                )}
            </label>
          ))}
        </div>
        <div className="mt-4 flex justify-center gap-3">
          <button disabled={busy} className={`${BTN} bg-blue-500`}>
            {editId
              ? "Update Entry"
              : addingFor
                ? "Save Material"
                : "Vehicle In"}
          </button>
          <button
            type="button"
            onClick={reset}
            className={`${BTN} bg-gray-400`}
          >
            Clear
          </button>
        </div>
      </form>

      <div className="bg-white shadow-md rounded-lg p-4">
        <input
          placeholder="Search vehicle, driver, party..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={`${BOX} max-w-sm mb-3`}
        />
        <VehicleGroupList
          rows={shown}
          fields={fields}
          type={type}
          autoSr={autoSr}
          cell={cell}
          busy={busy}
          onEdit={edit}
          onAddMaterial={addMaterial}
        />
      </div>
    </div>
  );
};

export default VehicleRegister;
