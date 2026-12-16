import { useEffect, useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import { baseURL } from "../../assets/assets";
import { formatISODateString } from "../../utils/dateUtils";

const TITLES = { loading: "Loading", unloading: "Unloading", scrap: "Scrap" };
const today = () =>
  new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const expired = (v) => v && /^\d{4}-/.test(v) && v.slice(0, 10) < today();

const VehicleDashboard = () => {
  const [date, setDate] = useState(today());
  const [stats, setStats] = useState({});
  const [inside, setInside] = useState([]);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await axios.get(`${baseURL}vehicle/overview`, {
          params: { date },
        });
        setStats(res.data.stats);
        setInside(res.data.inside);
      } catch {
        toast.error("Failed to fetch dashboard");
      }
    };
    load();
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, [date]);

  return (
    <div className="h-full overflow-y-auto bg-gray-100 p-4 max-w-full">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-3xl font-bold text-gray-800">Vehicle Dashboard</h1>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="p-2 border border-gray-300 rounded-lg text-sm bg-white"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
        {Object.entries(TITLES).map(([type, title]) => (
          <div key={type} className="bg-white shadow-md rounded-lg p-5">
            <h2 className="text-lg font-semibold text-gray-700 mb-3">
              {title}
            </h2>
            <div className="flex justify-between text-center">
              <div>
                <p className="text-3xl font-bold text-green-600">
                  {stats[type]?.inside ?? 0}
                </p>
                <p className="text-xs text-gray-500">Inside now</p>
              </div>
              <div>
                <p className="text-3xl font-bold text-blue-600">
                  {stats[type]?.inCount ?? 0}
                </p>
                <p className="text-xs text-gray-500">In on date</p>
              </div>
              <div>
                <p className="text-3xl font-bold text-purple-600">
                  {stats[type]?.outCount ?? 0}
                </p>
                <p className="text-xs text-gray-500">Out on date</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="bg-white shadow-md rounded-lg p-4">
        <h2 className="text-lg font-semibold text-gray-700 mb-3">
          Vehicles inside now
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-100 text-left text-gray-600">
              <tr>
                {[
                  "Register",
                  "Vehicle No",
                  "Party / Transport",
                  "Driver",
                  "Mobile",
                  "In Time",
                  "PUC",
                  "Insurance",
                ].map((h) => (
                  <th key={h} className="p-2 whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {inside.map((r) => (
                <tr
                  key={`${r.type}-${r.Id}`}
                  className="border-b border-gray-100"
                >
                  <td className="p-2">{TITLES[r.type]}</td>
                  <td className="p-2 font-semibold">{r.VehicleNo}</td>
                  <td className="p-2">{r.Party || "—"}</td>
                  <td className="p-2">{r.DriverName || "—"}</td>
                  <td className="p-2">{r.MobileNo || "—"}</td>
                  <td className="p-2 whitespace-nowrap">
                    {formatISODateString(r.InTime)}
                  </td>
                  <td
                    className={`p-2 ${expired(r.PucDate) ? "text-red-600 font-semibold" : ""}`}
                  >
                    {r.PucDate ? String(r.PucDate).slice(0, 10) : "—"}
                  </td>
                  <td
                    className={`p-2 ${expired(r.InsuranceDate) ? "text-red-600 font-semibold" : ""}`}
                  >
                    {r.InsuranceDate
                      ? String(r.InsuranceDate).slice(0, 10)
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!inside.length && (
            <p className="text-center text-gray-500 py-6">
              No vehicles inside right now.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default VehicleDashboard;
