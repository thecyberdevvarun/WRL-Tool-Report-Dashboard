import { QRCodeSVG } from "qrcode.react";

export default function PassSticker({ pass }) {
  return (
    <div className="flex flex-col items-center text-center">
      <QRCodeSVG value={pass.passCode} size={150} level="M" marginSize={4} />
      <p className="text-sm font-bold text-slate-900">{pass.passCode}</p>
      <p className="mt-1 text-sm font-bold text-slate-800">{pass.userName}</p>
      <p className="text-xs text-slate-500">{pass.userCode}</p>
    </div>
  );
}
