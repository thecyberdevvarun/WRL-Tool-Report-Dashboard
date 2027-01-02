import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import axios from "axios";
import { Printer } from "lucide-react";
import { baseURL } from "../../assets/assets.js";

const API = `${baseURL}mobile-pass/`;
const STORE = "mobilePassPrinter"; // the last choice, kept on this computer
const SIZES = ["50x25", "50x40", "50x50"];
const SELECT =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

const saved = () => {
  try {
    return JSON.parse(localStorage.getItem(STORE)) || {};
  } catch {
    return {};
  }
};

/** Choose a printer and sticker size, then print the given passes as one job. */
export default function PassPrinter({ passes }) {
  const [printers, setPrinters] = useState(null);
  const [failed, setFailed] = useState("");
  const [choice, setChoice] = useState(() => ({
    printer: "",
    size: SIZES[0],
    ...saved(),
  }));
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    let stale = false;
    axios
      .get(`${API}printers`, { withCredentials: true, timeout: 20000 })
      .then((res) => !stale && setPrinters(res.data.data || []))
      .catch(() => {
        if (stale) return;
        setPrinters([]);
        setFailed("The printer list could not be loaded.");
      });
    return () => {
      stale = true;
    };
  }, []);

  const choose = (key) => (e) => {
    const next = { ...choice, [key]: e.target.value };
    setChoice(next);
    localStorage.setItem(STORE, JSON.stringify(next));
  };
  // A remembered printer may have been removed from the list since.
  const printer = printers?.find((p) => String(p.id) === choice.printer);

  const print = async () => {
    setPrinting(true);
    try {
      const res = await axios.post(
        `${API}print`,
        {
          ids: passes.map((p) => p.id),
          printer: printer.id,
          size: choice.size,
        },
        { withCredentials: true, timeout: 60000 },
      );
      toast.success(res.data.message);
    } catch (e) {
      toast.error(e.response?.data?.message || "Printing failed", {
        duration: 8000,
      });
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className="w-full text-left">
      <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-2">
        <label className="text-xs font-semibold text-slate-600">
          Printer
          <select
            value={printer ? choice.printer : ""}
            onChange={choose("printer")}
            disabled={printing || !printers?.length}
            className={`${SELECT} mt-1 font-normal`}
          >
            <option value="">{printers ? "Select printer" : "Loading…"}</option>
            {printers?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.address && ` (${p.address})`}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600">
          Sticker size
          <select
            value={choice.size}
            onChange={choose("size")}
            disabled={printing}
            className={`${SELECT} mt-1 font-normal`}
          >
            {SIZES.map((s) => (
              <option key={s} value={s}>
                {s.replace("x", " × ")} mm
              </option>
            ))}
          </select>
        </label>
      </div>
      {failed && <p className="mt-2 text-xs text-red-600">{failed}</p>}
      <button
        type="button"
        onClick={print}
        disabled={!printer || printing}
        className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
      >
        <Printer size={15} />
        {printing
          ? "Printing…"
          : passes.length > 1
            ? `Print ${passes.length} stickers`
            : "Print sticker"}
      </button>
    </div>
  );
}
