import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { formatISODateString } from "../../utils/dateUtils";

// One vehicle visit = same vehicle + same In time (minute). Its material lines are grouped together.
const groupRows = (rows) => {
  const map = new Map();
  rows.forEach((r) => {
    const key = `${r.VehicleNo}|${String(r.InTime).slice(0, 16)}`;
    if (!map.has(key)) map.set(key, { key, lines: [] });
    map.get(key).lines.push(r);
  });
  const groups = [...map.values()];
  groups.forEach((g) => g.lines.sort((a, b) => a.Id - b.Id));
  return groups;
};

const CHIP = "px-2.5 py-0.5 rounded-full text-[11px] font-bold border";
const LINK = "text-xs font-semibold cursor-pointer disabled:opacity-50";

// One row per vehicle; click a row to see every material line. Without handlers it is read-only (History).
const VehicleGroupList = ({
  rows,
  fields,
  type,
  autoSr,
  cell,
  onEdit,
  onAddMaterial,
  onOut,
  busy,
  empty = "No vehicles for this date.",
}) => {
  const [open, setOpen] = useState(null);
  const groups = groupRows(rows);
  if (!groups.length)
    return <p className="text-center text-gray-500 py-6">{empty}</p>;
  const stop = (fn) => (e) => {
    e.stopPropagation();
    fn();
  };
  const heads = [
    "#",
    ...(autoSr ? ["Sr No"] : []),
    ...fields.map((f) => f.label),
    ...(type === "scrap" ? ["Net Weight"] : []),
    ...(onEdit ? ["Actions"] : []),
  ];

  return (
    <div className="divide-y divide-gray-100 border border-gray-100 rounded-lg overflow-hidden">
      {groups.map(({ key, lines }) => {
        const first = lines[0],
          last = lines[lines.length - 1];
        const inside = lines.some((l) => !l.OutTime);
        const sr = lines.map((l) => l.SrNo).filter((v) => v != null);
        const net = lines.reduce((s, l) => s + (Number(l.NetWeight) || 0), 0);
        const outTime = lines.reduce(
          (m, l) => (l.OutTime > m ? l.OutTime : m),
          "",
        );
        const isOpen = open === key;
        return (
          <div key={key}>
            <div
              onClick={() => setOpen(isOpen ? null : key)}
              className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 cursor-pointer hover:bg-gray-50 ${isOpen ? "bg-blue-50/50" : inside ? "bg-green-50/40" : ""}`}
            >
              <ChevronDown
                className={`w-4 h-4 text-gray-400 shrink-0 transition-transform ${isOpen ? "" : "-rotate-90"}`}
              />
              {autoSr && sr.length > 0 && (
                <span className="font-mono text-xs text-gray-400">
                  #
                  {Math.min(...sr) === Math.max(...sr)
                    ? sr[0]
                    : `${Math.min(...sr)}–${Math.max(...sr)}`}
                </span>
              )}
              <span className="text-sm font-bold text-gray-800">
                {first.VehicleNo}
              </span>
              <span className="text-xs text-gray-500">
                {first.PartyName || first.TransportName || "—"} ·{" "}
                {first.DriverName || "—"}
              </span>
              {type !== "loading" && (
                <span
                  className={`${CHIP} bg-purple-50 text-purple-700 border-purple-200`}
                >
                  {lines.length} {lines.length === 1 ? "material" : "materials"}
                </span>
              )}
              {type === "scrap" && net > 0 && (
                <span
                  className={`${CHIP} bg-amber-50 text-amber-700 border-amber-200`}
                >
                  Net {net.toLocaleString()} Kg
                </span>
              )}
              <span className="text-xs text-gray-500">
                In {formatISODateString(first.InTime)}
              </span>
              <span
                className={`${CHIP} ${inside ? "bg-green-50 text-green-700 border-green-200" : "bg-gray-100 text-gray-600 border-gray-200"}`}
              >
                {inside ? "Inside" : `Out ${formatISODateString(outTime)}`}
              </span>
              <span className="ml-auto flex gap-4">
                {onAddMaterial && inside && type !== "loading" && (
                  <button
                    className={`${LINK} text-purple-600`}
                    onClick={stop(() => onAddMaterial(last))}
                  >
                    Add material
                  </button>
                )}
                {onOut && inside && (
                  <button
                    disabled={busy}
                    className={`${LINK} text-red-600`}
                    onClick={stop(() => onOut(lines.find((l) => !l.OutTime)))}
                  >
                    Out
                  </button>
                )}
              </span>
            </div>
            {isOpen && (
              <div className="overflow-x-auto bg-gray-50/60 border-t border-gray-100">
                <table className="w-full text-xs">
                  <thead className="text-left text-gray-500">
                    <tr>
                      {heads.map((h) => (
                        <th
                          key={h}
                          className="px-3 py-2 whitespace-nowrap border-b border-gray-200"
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l, i) => (
                      <tr key={l.Id} className="border-b border-gray-100">
                        <td className="px-3 py-2 text-gray-400">{i + 1}</td>
                        {autoSr && (
                          <td className="px-3 py-2 font-semibold">
                            {l.SrNo ?? "—"}
                          </td>
                        )}
                        {fields.map((f) => (
                          <td
                            key={f.key}
                            className="px-3 py-2 whitespace-nowrap"
                          >
                            {cell(l, f)}
                          </td>
                        ))}
                        {type === "scrap" && (
                          <td className="px-3 py-2 font-semibold">
                            {l.NetWeight ?? "—"}
                          </td>
                        )}
                        {onEdit && (
                          <td className="px-3 py-2">
                            <button
                              className={`${LINK} text-blue-600`}
                              onClick={() => onEdit(l)}
                            >
                              Edit
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

export default VehicleGroupList;
