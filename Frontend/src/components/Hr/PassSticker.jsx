// Save as: components/hr/PassSticker.jsx   (npm i qrcode.react)
import { QRCodeSVG } from "qrcode.react";
import toast from "react-hot-toast";
import axios from "axios";
import { baseURL } from "../../assets/assets.js";

export default function PassSticker({ pass, disabled = false }) {
  const print = async () => {
    try {
      await axios.post(
        `${baseURL}mobile-pass/${pass.id}/print`,
        {},
        { withCredentials: true, timeout: 20000 },
      );
      toast.success("Sticker sent to SATO printer");
    } catch (e) {
      toast.error(e.response?.data?.message || "Printing failed");
    }
  };

  return (
    <div className="flex flex-col items-center text-center">
      <div>
        <QRCodeSVG value={pass.passCode} size={150} level="M" marginSize={4} />
      </div>
      <p className="font-mono text-sm font-bold text-slate-900">
        {pass.passCode}
      </p>
      <p className="mt-1 text-sm font-bold text-slate-800">{pass.userName}</p>
      <p className="text-xs text-slate-500">{pass.userCode}</p>
      <button
        type="button"
        onClick={print}
        disabled={disabled}
        className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
      >
        Print sticker
      </button>
    </div>
  );
}
