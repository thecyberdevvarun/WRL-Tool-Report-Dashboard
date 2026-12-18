import { useEffect, useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import { baseURL } from "../../assets/assets";
import { formatISODateString } from "../../utils/dateUtils";
import VehicleQuickRange from "../../components/vehicle-management/VehicleQuickRange";
import VehicleGroupList from "../../components/vehicle-management/VehicleGroupList";

const TABS = [
  ["loading", "Loading"],
  ["unloading", "Unloading"],
  ["scrap", "Scrap"],
];
const BOX =
  "p-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-400";
const today = () =>
  new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const monthStart = () => `${today().slice(0, 8)}01`;

const VehicleHistory = () => {
  const [type, setType] = useState("loading");
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [active, setActive] = useState("month");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [fields, setFields] = useState([]);
  const [autoSr, setAutoSr] = useState(false);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    setPage(1);
  }, [type, from, to, search]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      try {
        const res = await axios.get(`${baseURL}vehicle/history/${type}`, {
          params: { from, to, search, page },
        });
        setFields(res.data.fields);
        setAutoSr(res.data.autoSr);
        setRows(res.data.data);
        setTotal(res.data.total);
      } catch {
        toast.error("Failed to fetch history");
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [type, from, to, search, page]);

  const cell = (row, f) => {
    const v = row[f.key];
    if (v == null || v === "") return "—";
    if (f.type === "dt") return formatISODateString(v);
    return f.type === "d" ? String(v).slice(0, 10) : v;
  };
  const pages = Math.max(Math.ceil(total / 50), 1);

  return (
    <div className="h-full overflow-y-auto bg-gray-100 p-4 max-w-full">
      <h1 className="text-3xl font-bold text-center mb-4 text-gray-800">
        Vehicle History
      </h1>
      <div className="flex flex-wrap items-center gap-3 mb-4">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            onClick={() => setType(key)}
            className={`px-4 py-2 text-white text-sm font-semibold rounded-lg shadow-md cursor-pointer ${type === key ? "bg-blue-500" : "bg-gray-400 hover:bg-gray-500"}`}
          >
            {label}
          </button>
        ))}
        <div className="ml-auto">
          <VehicleQuickRange
            active={active}
            onPick={(key, f, t) => {
              setActive(key);
              setFrom(f);
              setTo(t);
            }}
          />
        </div>
        <input
          placeholder="Search vehicle, driver, party..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={BOX}
        />
      </div>
      <div className="bg-white shadow-md rounded-lg p-4">
        <VehicleGroupList
          rows={rows}
          fields={fields}
          type={type}
          autoSr={autoSr}
          cell={cell}
          empty="No records found."
        />
        <div className="flex items-center justify-between mt-3 text-sm text-gray-600">
          <span>{total} records</span>
          <div className="flex items-center gap-3">
            <button
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
              className="px-3 py-1 bg-gray-200 rounded-lg cursor-pointer disabled:opacity-50"
            >
              Previous
            </button>
            <span>
              Page {page} of {pages}
            </span>
            <button
              disabled={page >= pages}
              onClick={() => setPage(page + 1)}
              className="px-3 py-1 bg-gray-200 rounded-lg cursor-pointer disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default VehicleHistory;
