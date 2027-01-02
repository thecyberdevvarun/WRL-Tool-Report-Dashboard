import { useCallback, useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import axios from "axios";
import {
  ScanLine,
  Camera,
  CheckCircle2,
  XCircle,
  RotateCcw,
} from "lucide-react";
import { baseURL } from "../../../assets/assets.js";
import GatePassHeader from "../../../components/hr/Gatepassheader.jsx";

const API = `${baseURL}mobile-pass/verify/`;
const dateText = (v) =>
  v
    ? new Date(v).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : "No expiry";

// Accepts a plain pass code, or an older sticker that holds a full link
const toCode = (text) =>
  text.trim().split("/").filter(Boolean).pop()?.toUpperCase();

export default function VerifyMobilePass() {
  const [scanning, setScanning] = useState(false);
  const [input, setInput] = useState("");
  const [pass, setPass] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);
  const latest = useRef(0);

  const verify = useCallback(async (text) => {
    const code = toCode(text);
    if (!code) return;
    const id = ++latest.current;
    setScanning(false);
    setInput("");
    setPass(null);
    setError("");
    setBusy(true);
    try {
      const res = await axios.get(API + encodeURIComponent(code), {
        withCredentials: true,
        timeout: 20000,
      });
      if (id === latest.current) setPass({ ...res.data.data, passCode: code });
    } catch (e) {
      if (id === latest.current)
        setError(
          e.response?.status === 404
            ? "No record found for this QR code."
            : "Could not verify. Please try again.",
        );
    } finally {
      if (id === latest.current) {
        setBusy(false);
        inputRef.current?.focus(); // ready for the next handheld scan
      }
    }
  }, []);

  useEffect(() => {
    if (!scanning) return;
    const scanner = new Html5Qrcode("qr-reader");
    let done = false;
    const started = scanner.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 220, height: 220 } },
      (text) => {
        if (done) return;
        done = true;
        verify(text);
      },
    );
    started.catch(() => {
      setError(
        "Camera unavailable. Allow camera access and open the site over HTTPS.",
      );
      setScanning(false);
    });
    return () => {
      started
        .then(() => scanner.stop())
        .then(() => scanner.clear())
        .catch(() => {});
    };
  }, [scanning, verify]);

  const valid = pass?.status === "Active";
  const daysLeft =
    valid && pass.validTo
      ? Math.round(
          (Date.parse(pass.validTo) -
            Date.parse(new Date().toLocaleDateString("en-CA"))) /
            86400000,
        )
      : null;

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-100">
      <GatePassHeader
        icon={ScanLine}
        title="Verify Mobile Pass"
        subtitle="Scan a QR sticker to check validity"
      />

      <div className="flex-1 overflow-y-auto p-4">
        <div className="mx-auto grid max-w-4xl items-start gap-4 lg:grid-cols-2">
          {/* Scanner */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            {scanning ? (
              <>
                <div id="qr-reader" className="overflow-hidden rounded-xl" />
                <button
                  onClick={() => setScanning(false)}
                  className="mt-3 w-full rounded-lg border border-slate-200 py-2.5 text-sm font-semibold text-slate-600"
                >
                  Stop camera
                </button>
              </>
            ) : (
              <button
                onClick={() => {
                  setPass(null);
                  setError("");
                  setScanning(true);
                }}
                className="flex h-56 w-full flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100"
              >
                <Camera size={42} />
                <span className="text-sm font-bold">
                  Tap to scan with camera
                </span>
              </button>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                verify(input);
              }}
              className="mt-4 flex gap-2"
            >
              <input
                ref={inputRef}
                autoFocus
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Use scanner gun or type Pass ID"
                className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-100"
              />
              <button className="rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white">
                Verify
              </button>
            </form>
          </div>

          {/* Result */}
          <div
            aria-live="polite"
            className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
          >
            {pass ? (
              <>
                <div
                  className={`bg-gradient-to-br p-6 text-center text-white ${valid ? "from-emerald-500 to-emerald-700" : "from-red-500 to-red-700"}`}
                >
                  {valid ? (
                    <CheckCircle2 size={64} className="mx-auto" />
                  ) : (
                    <XCircle size={64} className="mx-auto" />
                  )}
                  <h2 className="mt-2 text-3xl font-extrabold">
                    {valid ? "VALID PASS" : "NOT VALID"}
                  </h2>
                  <p className="text-sm opacity-90">
                    {valid
                      ? daysLeft === null
                        ? "Active"
                        : daysLeft === 0
                          ? "Expires today"
                          : `${daysLeft} days left`
                      : pass.status}
                  </p>
                </div>
                <div className="p-5">
                  <div className="text-center">
                    <p className="text-lg font-bold text-slate-800">
                      {pass.userName}
                    </p>
                    <p className="text-sm text-slate-500">
                      {pass.userCode} · {pass.deptName}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      {pass.passCode}
                    </p>
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                    {[
                      ["Created", pass.createdAt],
                      ["Valid from", pass.validFrom],
                      ["Expires", pass.validTo],
                    ].map(([label, v]) => (
                      <div key={label} className="rounded-xl bg-slate-50 p-2.5">
                        <p className="text-[10px] font-semibold uppercase text-slate-400">
                          {label}
                        </p>
                        <p className="mt-1 text-xs font-bold text-slate-700">
                          {dateText(v)}
                        </p>
                      </div>
                    ))}
                  </div>
                  <button
                    onClick={() => {
                      setPass(null);
                      setScanning(true);
                    }}
                    className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-800 py-2.5 text-sm font-semibold text-white"
                  >
                    <RotateCcw size={15} /> Scan next
                  </button>
                </div>
              </>
            ) : (
              <div
                className={`flex min-h-72 flex-col items-center justify-center gap-3 p-6 text-center text-sm ${error ? "text-red-600" : "text-slate-400"}`}
              >
                {error ? <XCircle size={48} /> : <ScanLine size={48} />}
                <p className="font-semibold">
                  {busy ? "Checking pass…" : error || "Waiting for a scan"}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
