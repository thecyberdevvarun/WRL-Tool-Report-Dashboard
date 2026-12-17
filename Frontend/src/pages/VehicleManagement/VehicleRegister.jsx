import { useEffect, useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import { baseURL } from "../../assets/assets";
import { formatISODateString } from "../../utils/dateUtils";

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
  const [date, setDate] = useState(today());
  const [fields, setFields] = useState([]);
  const [autoSr, setAutoSr] = useState(false);
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState({});
  const [editId, setEditId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");

  const load = async () => {
    try {
      const res = await axios.get(`${baseURL}vehicle/${type}`, {
        params: { date },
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
  };
  useEffect(() => {
    reset();
    setRows([]);
    setFields([]);
  }, [type]);
  useEffect(() => {
    load();
  }, [type, date]);

  const run = async (request) => {
    setBusy(true);
    try {
      const res = await request();
      toast.success(res.data.message);
      await load();
      return true;
    } catch (error) {
      toast.error(error.response?.data?.message || "Something went wrong");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const ok = await run(() =>
      editId
        ? axios.put(`${baseURL}vehicle/${type}/${editId}`, form)
        : axios.post(`${baseURL}vehicle/${type}`, form),
    );
    if (ok) reset();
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
    setForm(toForm(row));
    setEditId(row.Id);
  };

  // Same vehicle, next material: copy details, clear the material fields
  const addMaterial = (row) => {
    const next = { ...toForm(row), InTime: row.InTime };
    [
      "Material",
      "MaterialCode",
      "MaterialName",
      "SlipNo",
      "GrossWeight",
      "InvoiceQty",
    ].forEach((k) => delete next[k]);
    next.TareWeight = row.GrossWeight ?? "";
    setForm(next);
    setEditId(null);
  };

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
        Vehicle Management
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
        <div className="ml-auto flex gap-2">
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={BOX}
          />
          <a
            href={`${baseURL}vehicle/report?date=${date}`}
            className={`${BTN} bg-green-500 whitespace-nowrap`}
          >
            Download Excel
          </a>
        </div>
      </div>

      <form
        onSubmit={handleSave}
        className="bg-white shadow-md rounded-lg p-6 mb-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          {fields.map((f) => (
            <label key={f.key} className="text-sm font-semibold text-gray-700">
              {f.label}
              <input
                type={INPUT[f.type]}
                step={f.type === "n" ? "0.01" : undefined}
                required={f.key === "VehicleNo" || f.key === "SrNo"}
                value={form[f.key] ?? ""}
                className={BOX}
                onChange={(e) =>
                  setForm({
                    ...form,
                    [f.key]:
                      f.key === "VehicleNo"
                        ? e.target.value.toUpperCase()
                        : e.target.value,
                  })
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
            {editId ? "Update Entry" : "Vehicle In"}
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
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-gray-100 text-left text-gray-600">
              <tr>
                {[
                  ...(autoSr ? ["Sr No"] : []),
                  "In Time",
                  "Out Time",
                  ...fields.map((f) => f.label),
                  ...(type === "scrap" ? ["Net Weight"] : []),
                  "Actions",
                ].map((h) => (
                  <th key={h} className="p-2 whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr
                  key={r.Id}
                  className={`border-b border-gray-100 ${r.OutTime ? "" : "bg-green-50"}`}
                >
                  {autoSr && (
                    <td className="p-2 font-semibold">{r.SrNo ?? "—"}</td>
                  )}
                  <td className="p-2 whitespace-nowrap">
                    {formatISODateString(r.InTime)}
                  </td>
                  <td className="p-2 whitespace-nowrap">
                    {r.OutTime ? formatISODateString(r.OutTime) : "Inside"}
                  </td>
                  {fields.map((f) => (
                    <td key={f.key} className="p-2 whitespace-nowrap">
                      {cell(r, f)}
                    </td>
                  ))}
                  {type === "scrap" && (
                    <td className="p-2 font-semibold">{r.NetWeight ?? "—"}</td>
                  )}
                  <td className="p-2 whitespace-nowrap space-x-3 font-semibold">
                    <button
                      onClick={() => edit(r)}
                      className="text-blue-600 cursor-pointer"
                    >
                      Edit
                    </button>
                    {type !== "loading" && !r.OutTime && (
                      <button
                        onClick={() => addMaterial(r)}
                        className="text-purple-600 cursor-pointer"
                      >
                        Add material
                      </button>
                    )}
                    {!r.OutTime && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          run(() =>
                            axios.patch(
                              `${baseURL}vehicle/${type}/${r.Id}/out`,
                            ),
                          )
                        }
                        className="text-red-600 cursor-pointer"
                      >
                        Out
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shown.length && (
            <p className="text-center text-gray-500 py-6">
              No vehicles for this date.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default VehicleRegister;
