import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
  Calendar,
  Flame,
  Loader2,
  PackageOpen,
  User,
  WifiOff,
  X,
} from "lucide-react";
import {
  BRAZING_LINES,
  REFRESH_MS,
  SHIFT_HOURS,
  detectCurrentShift,
  effPct,
  effTone,
  fetchBrazing,
  fmt,
  num,
  operatorPhotoUrl,
} from "./brazing.config";

/* ─────────────────────────────────────────────────────────────────────────
   SIZING — write sizes as s(<px at 1920×1080>); they scale with the page.
───────────────────────────────────────────────────────────────────────── */
const s = (px) => `calc(var(--u) * ${(px / 19.2).toFixed(4)})`;

const DESIGN_W = 1920;
const EMBER = "#c2410c";
const INK = "#1c1917"; // header / strong text
const OK_GREEN = "#15803d";
const NOT_OK_RED = "#dc2626";

/* Shape of the operator photo box (width / height). Your photos are about 5:4.
   Use "1 / 1" for square or "4 / 5" for portrait if your photos change. */
const PHOTO_RATIO = "5 / 4";

const pad = (n) => String(n).padStart(2, "0");
const pctText = (p) =>
  p === null ? "—" : `${p >= 99.95 ? 100 : p.toFixed(1)}%`;

/* Scales the 1920px design to the real window (TV, laptop, any display scaling) */
const useFitScale = () => {
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const onResize = () =>
      setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const scale = vp.w / DESIGN_W;
  return { scale, canvasH: vp.h / scale };
};

const Clock = () => {
  const [t, setT] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setT(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <span
      className="font-black tabular-nums leading-none"
      style={{ fontSize: s(56) }}
    >
      {pad(t.getHours())}:{pad(t.getMinutes())}:{pad(t.getSeconds())}
    </span>
  );
};

/* ── Line summary: one strip, four figures, line efficiency is the loud one ── */
const Figure = ({ label, value, color }) => (
  <div className="min-w-0 flex flex-col" style={{ gap: s(6) }}>
    <span
      className="font-semibold text-stone-500 leading-none whitespace-nowrap"
      style={{ fontSize: s(28) }}
    >
      {label}
    </span>
    <span
      className="font-black tabular-nums leading-none whitespace-nowrap"
      style={{ color, fontSize: s(80) }}
    >
      {value}
    </span>
  </div>
);

const SummaryStrip = ({ totals, tone }) => (
  <div
    className="shrink-0 grid bg-white border border-stone-200 overflow-hidden"
    style={{
      gridTemplateColumns: "1fr 1fr 1fr 1.15fr",
      borderRadius: s(24),
      boxShadow: "0 1px 2px rgba(28,25,23,0.06)",
    }}
  >
    {[
      ["Total joints", fmt(totals.joints), INK],
      ["OK", fmt(totals.ok), OK_GREEN],
      ["Not OK", fmt(totals.notOk), NOT_OK_RED],
    ].map(([label, value, color]) => (
      <div
        key={label}
        className="border-r border-stone-200"
        style={{ padding: `${s(18)} ${s(32)}` }}
      >
        <Figure label={label} value={value} color={color} />
      </div>
    ))}
    <div
      className="flex items-center justify-between"
      style={{
        background: tone.color,
        padding: `${s(18)} ${s(32)}`,
        gap: s(16),
      }}
    >
      <div className="flex flex-col" style={{ gap: s(6) }}>
        <span
          className="font-semibold text-white/85 leading-none whitespace-nowrap"
          style={{ fontSize: s(28) }}
        >
          Line efficiency
        </span>
        <span
          className="font-black tabular-nums leading-none text-white whitespace-nowrap"
          style={{ fontSize: s(80) }}
        >
          {pctText(totals.pct)}
        </span>
      </div>
      <span
        className="font-bold text-white leading-tight text-right"
        style={{ fontSize: s(28) }}
      >
        {tone.text}
      </span>
    </div>
  </div>
);

/* ── Operator photo: fills the card, initials / icon when there is no photo ── */
const Photo = ({ src, name }) => {
  const [bad, setBad] = useState(false);
  const initials = (name || "")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  if (src && !bad) {
    // Full photo, never cropped. A blurred copy fills any leftover space.
    return (
      <>
        <img
          src={src}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover"
          style={{
            filter: "blur(28px) brightness(0.8)",
            transform: "scale(1.2)",
          }}
        />
        <img
          src={src}
          alt={name}
          onError={() => setBad(true)}
          className="absolute inset-0 w-full h-full object-contain"
        />
      </>
    );
  }
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-stone-200">
      {initials ? (
        <span
          className="font-black text-stone-400"
          style={{ fontSize: s(150) }}
        >
          {initials}
        </span>
      ) : (
        <User
          className="text-stone-300"
          style={{ width: s(180), height: s(180) }}
          strokeWidth={1.2}
        />
      )}
    </div>
  );
};

const Stat = ({ label, value, color }) => (
  <div className="min-w-0 flex flex-col" style={{ gap: s(6) }}>
    <span
      className="font-semibold text-stone-500 leading-none whitespace-nowrap"
      style={{ fontSize: s(26) }}
    >
      {label}
    </span>
    <span
      className="font-black tabular-nums leading-none"
      style={{ color, fontSize: s(68) }}
    >
      {fmt(value)}
    </span>
  </div>
);

/* ── One brazing machine ── */
const MachineCard = ({ m }) => {
  const pct = effPct(m);
  const tone = effTone(pct);
  const photo = m.OperatorPhoto ?? operatorPhotoUrl(m.OperatorCode);

  return (
    <article
      className="min-w-0 min-h-0 bg-white flex flex-col border border-stone-200 overflow-hidden"
      style={{
        borderRadius: s(26),
        borderTop: `${s(10)} solid ${tone.color}`,
        boxShadow: "0 1px 2px rgba(28,25,23,0.06)",
      }}
    >
      <div
        className="shrink-0 flex items-center justify-between"
        style={{ padding: `${s(16)} ${s(26)}`, gap: s(16) }}
      >
        <h2
          className="font-black leading-none truncate min-w-0"
          style={{ fontSize: s(44), color: INK }}
        >
          {m.MachineName}
        </h2>
        <span
          className="shrink-0 font-bold leading-none"
          style={{ fontSize: s(26), color: tone.color }}
        >
          {tone.text}
        </span>
      </div>

      {/* Big operator photo with name and efficiency on top of it */}
      <div
        className="flex-1 min-h-0 flex items-center"
        style={{ padding: `0 ${s(26)}` }}
      >
        <div
          className="relative w-full overflow-hidden bg-stone-200"
          style={{
            borderRadius: s(20),
            aspectRatio: PHOTO_RATIO,
            maxHeight: "100%",
          }}
        >
          <Photo key={photo ?? "none"} src={photo} name={m.OperatorName} />
          <div
            className="absolute inset-x-0 bottom-0 flex items-end justify-between"
            style={{
              padding: `${s(70)} ${s(24)} ${s(20)}`,
              gap: s(16),
              background:
                "linear-gradient(to top, rgba(28,25,23,0.9), rgba(28,25,23,0))",
            }}
          >
            <div className="min-w-0 text-white">
              <p
                className="font-black leading-tight truncate"
                style={{ fontSize: s(46) }}
              >
                {m.OperatorName || "Not assigned"}
              </p>
              <p
                className="font-semibold text-white/75 leading-none tabular-nums"
                style={{ fontSize: s(28), marginTop: s(6) }}
              >
                {m.OperatorCode
                  ? `ID ${m.OperatorCode}`
                  : "No operator logged in"}
              </p>
            </div>
            <div
              className="shrink-0 text-white text-center"
              style={{
                background: tone.color,
                borderRadius: s(18),
                padding: `${s(10)} ${s(22)}`,
              }}
            >
              <p
                className="font-black tabular-nums leading-none"
                style={{ fontSize: s(72) }}
              >
                {pctText(pct)}
              </p>
              <p
                className="font-semibold leading-none"
                style={{ fontSize: s(22), marginTop: s(6) }}
              >
                Efficiency
              </p>
            </div>
          </div>
        </div>
      </div>

      <div
        className="shrink-0 grid grid-cols-3"
        style={{ padding: `${s(20)} ${s(26)} ${s(24)}`, gap: s(14) }}
      >
        <Stat label="Total joints" value={m.TotalJoints} color={INK} />
        <Stat label="OK" value={m.TotalOk} color={OK_GREEN} />
        <Stat label="Not OK" value={m.TotalNotOk} color={NOT_OK_RED} />
      </div>
    </article>
  );
};

/* ═════════════════════════════════════════════════════════════════════════ */

const BrazingDashboard = ({ lineKey: propKey }) => {
  const { lineKey: paramKey } = useParams();
  const lineKey = propKey ?? paramKey;
  const navigate = useNavigate();
  const line = BRAZING_LINES.find((l) => l.key === lineKey);
  const { scale, canvasH } = useFitScale();

  const [machines, setMachines] = useState(null); // null = first load not done
  const [shiftInfo, setShiftInfo] = useState(detectCurrentShift);
  const [lastFetched, setLastFetched] = useState(null);
  const [offline, setOffline] = useState(false);

  const exit = useCallback(
    () => navigate("/display/management?type=brazing"),
    [navigate],
  );

  // Unknown line in the URL → back to Management
  useEffect(() => {
    if (!line) {
      toast.error("Brazing line not found.");
      navigate("/display/management?type=brazing", { replace: true });
    }
  }, [line, navigate]);

  // Shift is re-detected from the clock on every refresh, so it switches by itself at 08:00 / 20:00
  const load = useCallback(
    async (isFirst = false) => {
      if (!line) return;
      const info = detectCurrentShift();
      setShiftInfo((prev) =>
        prev.shift === info.shift && prev.shiftDate === info.shiftDate
          ? prev
          : info,
      );
      try {
        const list = await fetchBrazing(line.key, info);
        setMachines(list);
        setLastFetched(new Date());
        setOffline(false);
      } catch {
        setOffline(true);
        if (isFirst) {
          toast.error("Failed to load brazing data. Retrying automatically.");
          setMachines((prev) => prev ?? []);
        }
      }
    },
    [line],
  );

  useEffect(() => {
    load(true);
    const id = setInterval(load, REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  const totals = useMemo(() => {
    const list = machines ?? [];
    const joints = list.reduce((a, m) => a + (num(m.TotalJoints) ?? 0), 0);
    const ok = list.reduce((a, m) => a + (num(m.TotalOk) ?? 0), 0);
    const notOk = list.reduce((a, m) => a + (num(m.TotalNotOk) ?? 0), 0);
    return { joints, ok, notOk, pct: joints > 0 ? (ok / joints) * 100 : null };
  }, [machines]);

  if (!line) return null;

  const overall = effTone(totals.pct);
  const cols = Math.min(Math.max(machines?.length ?? 1, 1), 3);

  return (
    <div className="fixed inset-0 z-9999 bg-stone-100 overflow-hidden">
      <div
        className="flex flex-col bg-stone-100 overflow-hidden font-sans"
        style={{
          width: DESIGN_W,
          height: canvasH,
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
      >
        {/* ── Top bar ── */}
        <div className="flex items-center gap-2.5 px-4 py-1.5 bg-white border-b border-stone-200 shrink-0">
          <span className="font-extrabold text-[13px] text-stone-900 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
            {line.label} brazing
          </span>
          <div className="w-px h-5 bg-stone-200" />
          {lastFetched && !offline && (
            <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Live, refreshes every {REFRESH_MS / 1000}s
            </span>
          )}
          {offline && (
            <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-300 text-amber-700 text-[11px] font-bold">
              <WifiOff className="w-3 h-3" />
              Connection lost. Showing the last data.
            </span>
          )}
          <span className="flex items-center gap-1.5 px-2.5 py-1 border border-stone-200 rounded-lg text-xs text-stone-600 bg-stone-50 font-mono">
            <Calendar className="w-3 h-3 text-stone-400 shrink-0" />
            {shiftInfo.shiftDate}
          </span>
          <div className="ml-auto flex gap-2 items-center">
            {lastFetched && (
              <span className="text-[11px] text-stone-400">
                Updated {lastFetched.toLocaleTimeString()}
              </span>
            )}
            <button
              onClick={exit}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-red-50 text-red-500 border border-red-300 transition-all hover:bg-red-100"
            >
              <X className="w-3 h-3" /> Exit
            </button>
          </div>
        </div>

        {/* ── Loading ── */}
        {machines === null && (
          <div className="flex-1 flex flex-col items-center justify-center bg-white gap-3.5">
            <Loader2 className="w-8 h-8 animate-spin text-orange-600" />
            <p className="text-sm text-stone-400">Loading brazing data…</p>
          </div>
        )}

        {/* ── Page ── */}
        {machines !== null && (
          <div
            className="w-full h-full flex-1 min-h-0 flex flex-col overflow-hidden"
            style={{ containerType: "size", "--u": "min(1cqw, 1.7778cqh)" }}
          >
            <header
              className="shrink-0 flex items-stretch justify-between text-white"
              style={{ background: INK }}
            >
              <div className="flex items-center min-w-0">
                <div
                  className="self-stretch flex items-center justify-center"
                  style={{ background: EMBER, width: s(120) }}
                >
                  <Flame
                    style={{ width: s(64), height: s(64) }}
                    strokeWidth={2.2}
                  />
                </div>
                <div
                  className="flex items-baseline min-w-0"
                  style={{ gap: s(26), padding: `${s(16)} ${s(32)}` }}
                >
                  <h1
                    className="font-black leading-none truncate"
                    style={{ fontSize: s(56) }}
                  >
                    {line.label} brazing
                  </h1>
                </div>
              </div>
              <div
                className="flex items-center shrink-0"
                style={{ gap: s(40), padding: `${s(12)} ${s(36)}` }}
              >
                <div className="flex flex-col items-end" style={{ gap: s(8) }}>
                  <span
                    className="font-black leading-none"
                    style={{ fontSize: s(46) }}
                  >
                    Shift {shiftInfo.shift}
                  </span>
                  <span
                    className="font-semibold text-stone-400 leading-none"
                    style={{ fontSize: s(26) }}
                  >
                    {SHIFT_HOURS[shiftInfo.shift]}
                  </span>
                </div>
                <div
                  className="self-stretch"
                  style={{ width: 1, background: "#44403c" }}
                />
                <div className="flex flex-col items-end" style={{ gap: s(8) }}>
                  <span
                    className="font-semibold text-stone-400 tabular-nums leading-none"
                    style={{ fontSize: s(28) }}
                  >
                    {shiftInfo.shiftDate}
                  </span>
                  <Clock />
                </div>
              </div>
            </header>

            <div
              className="flex-1 min-h-0 flex flex-col"
              style={{ padding: `${s(18)} ${s(24)} ${s(24)}`, gap: s(18) }}
            >
              <SummaryStrip totals={totals} tone={overall} />

              {machines.length > 0 ? (
                <div
                  className="flex-1 min-h-0 grid"
                  style={{
                    gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                    gridAutoRows: "minmax(0, 1fr)",
                    gap: s(18),
                  }}
                >
                  {machines.map((m, i) => (
                    <MachineCard key={m.MachineName ?? i} m={m} />
                  ))}
                </div>
              ) : (
                <div
                  className="flex-1 min-h-0 bg-white border border-stone-200 flex flex-col items-center justify-center text-stone-400"
                  style={{ borderRadius: s(26), gap: s(16) }}
                >
                  <PackageOpen
                    className="opacity-25"
                    style={{ width: s(140), height: s(140) }}
                    strokeWidth={1.2}
                  />
                  <p className="font-bold" style={{ fontSize: s(40) }}>
                    {offline
                      ? "Could not load brazing data. Retrying automatically."
                      : "No brazing machines reported for this shift"}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default BrazingDashboard;
