// Save as: components/hr/PassSticker.jsx   (npm i qrcode.react)
import { useRef } from "react";
import { QRCodeSVG } from "qrcode.react";
import toast from "react-hot-toast";

const safe = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export default function PassSticker({ pass, disabled = false }) {
  const qrRef = useRef(null);

  const print = () => {
    const win = window.open("", "_blank", "width=400,height=500");
    if (!win) return toast.error("Please allow pop-ups to print the sticker");

    win.document.write(`<!doctype html><html><head><title>Mobile Pass</title>
      <style>
        @page { margin: 0; }
        body { margin: 0; font-family: Arial, sans-serif; text-align: center; }
        .sticker { width: 40mm; margin: auto; padding: 2mm; }
        svg { width: 30mm; height: 30mm; }
        .name { font-size: 10px; font-weight: bold; margin-top: 1mm; }
        .code { font-size: 10px; }
      </style></head><body>
      <div class="sticker">
        ${qrRef.current.innerHTML}
        <div class="name">${safe(pass.userName)}</div>
        <div class="code">${safe(pass.userCode)}</div>
      </div></body></html>`);
    win.document.close();
    win.focus();
    win.print();
    win.close();
  };

  return (
    <div className="flex flex-col items-center text-center">
      <div ref={qrRef}>
        <QRCodeSVG value={pass.passCode} size={150} level="M" marginSize={4} />
      </div>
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
