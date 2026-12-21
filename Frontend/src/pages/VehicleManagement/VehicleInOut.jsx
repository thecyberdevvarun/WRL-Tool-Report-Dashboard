import { useEffect, useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import { baseURL } from "../../assets/assets";
import { formatISODateString } from "../../utils/dateUtils";

const TITLES = { loading: "Loading", unloading: "Unloading", scrap: "Scrap" };
const today = () =>
  new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);

const VehicleInOut = () => {
  const [inside, setInside] = useState([]);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null); // row waiting for "Yes, Out"

  const load = async () => {
    try {
      const res = await axios.get(`${baseURL}vehicle/overview`, {
        params: { date: today() },
      });
      setInside(res.data.inside);
    } catch {
      toast.error("Failed to fetch vehicles");
    }
  };
  useEffect(() => {
    load();
  }, []);

  const matches = inside.filter((r) =>
    `${r.VehicleNo} ${r.DriverName} ${r.Party}`
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );

  const markOut = async (row) => {
    setBusy(true);
    try {
      const res = await axios.patch(
        `${baseURL}vehicle/${row.type}/${row.Id}/out`,
        { vehicleNo: row.VehicleNo },
      );
      toast.success(`${row.VehicleNo}: ${res.data.message}`);
      setSearch("");
      setConfirm(null);
      await load();
    } catch (error) {
      toast.error(
        error.response?.data?.message || "Failed to mark vehicle out",
      );
    } finally {
      setBusy(false);
    }
  };

  // Type or scan a vehicle number and press Enter: one match goes out straight away
  const onEnter = (e) => {
    if (e.key !== "Enter") return;
    if (matches.length === 1) setConfirm(`${matches[0].type}-${matches[0].Id}`);
    else
      toast.error(
        matches.length
          ? "More than one match, press Out on the right vehicle"
          : "Vehicle is not inside",
      );
  };

  return (
    <div className="h-full overflow-y-auto bg-gray-100 p-4 max-w-full">
      <h1 className="text-3xl font-bold text-center mb-4 text-gray-800">
        Vehicle In / Out
      </h1>
      <div className="bg-white shadow-md rounded-lg p-6 mb-4">
        <input
          autoFocus
          placeholder="Type vehicle number and press Enter to mark it out"
          value={search}
          onChange={(e) => setSearch(e.target.value.toUpperCase())}
          onKeyDown={onEnter}
          className="w-full p-3 border border-gray-300 rounded-lg text-lg focus:outline-none focus:ring-2 focus:ring-blue-400"
        />
        <p className="text-xs text-gray-500 mt-2">
          New vehicles are entered on the Vehicle Entry page.
        </p>
      </div>
      <div className="bg-white shadow-md rounded-lg p-4">
        <table className="w-full text-sm">
          <thead className="bg-gray-100 text-left text-gray-600">
            <tr>
              {[
                "Register",
                "Vehicle No",
                "Party / Transport",
                "Driver",
                "In Time",
                "",
              ].map((h) => (
                <th key={h} className="p-2">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matches.map((r) => (
              <tr
                key={`${r.type}-${r.Id}`}
                className="border-b border-gray-100"
              >
                <td className="p-2">{TITLES[r.type]}</td>
                <td className="p-2 font-semibold">{r.VehicleNo}</td>
                <td className="p-2">{r.Party || "—"}</td>
                <td className="p-2">{r.DriverName || "—"}</td>
                <td className="p-2 whitespace-nowrap">
                  {formatISODateString(r.InTime)}
                </td>
                <td className="p-2 text-right">
                  {confirm === `${r.type}-${r.Id}` ? (
                    <span className="inline-flex flex-wrap items-center justify-end gap-2">
                      <span className="text-xs text-gray-600">
                        Mark <b>{r.VehicleNo}</b> out?
                      </span>
                      <button
                        disabled={busy}
                        onClick={() => markOut(r)}
                        className="px-3 py-1 bg-red-600 text-white font-semibold rounded-lg shadow-md cursor-pointer disabled:opacity-50"
                      >
                        Yes, Out
                      </button>
                      <button
                        onClick={() => setConfirm(null)}
                        className="px-3 py-1 bg-gray-200 text-gray-700 font-semibold rounded-lg cursor-pointer"
                      >
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button
                      disabled={busy}
                      onClick={() => setConfirm(`${r.type}-${r.Id}`)}
                      className="px-4 py-1 bg-red-500 text-white font-semibold rounded-lg shadow-md cursor-pointer disabled:opacity-50"
                    >
                      Out
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!matches.length && (
          <p className="text-center text-gray-500 py-6">No vehicles inside.</p>
        )}
      </div>
    </div>
  );
};

export default VehicleInOut;
