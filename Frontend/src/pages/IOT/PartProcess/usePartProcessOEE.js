import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useSelector } from "react-redux";
import toast from "react-hot-toast";
import {
  selectMaterials, selectShifts, selectShiftHistory, getMaterialByModel,
  isActiveShift, shiftElapsedMins, shiftDurationMins, shiftPlannedProductionMins, toMins as sliceToMins,
} from "../../../redux/slices/masterConfigSlice.js";
import axios from "axios";
import { computeWindowMetrics, ensureAbsTimes, mapWithAbsTimes, selectWindowRecords } from "../../../utils/partProcessMetrics.js";
import { PART_PROCESS_API } from "../../../utils/factoryOsClient.js";
import { enrichRecords, detectChangeovers, changeoverStats, isPunchingPart, resolveShiftAsOf } from "../../../utils/productionLogic.js";
import { getTodayRange, getYesterdayRange, formatDateTimeLocal } from "../../../utils/dateUtils.js";

// ─────────────────────────────────────────────────────────────────────────────
// PURE HELPERS  (shared between the Part Process Overview card and Dashboard)
// ─────────────────────────────────────────────────────────────────────────────

export const p2 = (n) => String(n).padStart(2, "0");

/** Parse "HH:MM:SS" → total seconds */
export const parseDurSecs = (dur = "00:00:00") => {
  const [h, m, s] = (dur || "00:00:00").split(":").map(Number);
  return (h || 0) * 3600 + (m || 0) * 60 + (s || 0);
};

// Do NOT shadow the imported toMins. Use a single canonical implementation
// here and refer to it everywhere. Supports "HH:MM", "HH:MM:SS" and full ISO
// datetime strings.
export const timeStrToMins = (t) => {
  if (!t) return null;
  const s = String(t);
  // Handle "YYYY-MM-DD HH:MM:SS" or "YYYY-MM-DDTHH:MM:SS"
  const timePart = s.includes("T") ? s.split("T")[1]
                 : s.length > 10 && s.includes(" ") ? s.split(" ")[1]
                 : s;
  const p = timePart.split(":");
  return (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1], 10) || 0);
};

export const oeeColor = (v) =>
  v >= 85 ? "#22c55e" : v >= 65 ? "#f59e0b" : "#ef4444";

// Overnight normalisation used CONSISTENTLY throughout (OEE graph, timeline,
// changeovers, shift-filter). Given a shift, returns a function that adds
// 1440 to any time whose raw minute-value falls in the "after-midnight"
// portion of an overnight shift.
export const makeNormalizer = (shiftStartMins, shiftEndMins) => {
  const isOvernight = shiftStartMins !== null && shiftEndMins !== null && shiftEndMins <= shiftStartMins;
  if (!isOvernight || shiftStartMins === null) return (m) => m;         // no-op for day shifts
  return (m) => (m !== null && m < shiftStartMins ? m + 1440 : m);
};

// Today string helper
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};

// Next date string helper
const nextDateStr = (dateStr) => {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};


// ─────────────────────────────────────────────────────────────────────────────
// PUNCHING COMPONENT HELPERS
// ─────────────────────────────────────────────────────────────────────────────

export const componentQtyFromMaster = (machineQty, mat) => {
  const q            = machineQty || 0;
  const noOfSheet    = Number(mat?.noOfSheet) || 0;
  const compPerSheet = Number(mat?.actualComponentsPerSheet) || 0;
  return isPunchingPart(mat) && noOfSheet > 0 && compPerSheet > 0
    ? noOfSheet * compPerSheet * q
    : q;
};

// Actual component CT = (machine cycle time + load/unload allowance) spread
// across every component produced per machine cycle (comps/sheet × sheets/cycle)
// — same formula as ProductionReport.jsx / productionLogic.js's Actual CT.
const componentCTFromMaster = (sheetCT, mat) => {
  const noOfSheet    = Number(mat?.noOfSheet) || 0;
  const compPerSheet = Number(mat?.actualComponentsPerSheet) || 0;
  const loadUnload   = Number(mat?.pncLoadingUnloading) || 0;
  if (!isPunchingPart(mat) || compPerSheet <= 0 || noOfSheet <= 0) return null;
  return Math.round((((Number(sheetCT) || 0) + loadUnload) / (noOfSheet * compPerSheet)) * 100) / 100;
};

// ─────────────────────────────────────────────────────────────────────────────
// CLOCK HOOK
// ─────────────────────────────────────────────────────────────────────────────

export const useClock = () => {
  const [t, setT] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setT(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return t;
};

// ─────────────────────────────────────────────────────────────────────────────
// OEE CALCULATION HELPER
// ─────────────────────────────────────────────────────────────────────────────
// Single canonical OEE calculator used for BOTH "All Shifts" and per-shift
// views.
//
// Key rules:
//   • Q falls back to 100 when no quality field is present (qUnverified flag)
//   • P falls back to 100 when no ideal cycle time in master config (pUnverified)
//   • runTimeMins and downTimeMins are ALWAYS returned
//   • No hardcoded P = 80

export const computeOEE = ({
  prodRecords = [],
  downRecords = [],
  records = null,
  materials,
  realShiftNames = [],
  // Kept for call-site compatibility — the shared calculation measures time
  // from the events themselves and no longer needs a configured plan.
  plannedMins, // eslint-disable-line no-unused-vars
  shiftStartMins, // eslint-disable-line no-unused-vars
}) => {
  // Same calculation as the Production Report (utils/partProcessMetrics.js):
  // measured run time, merged downtime (breaks excluded), slow loading and
  // minor stops, time-weighted A/P/Q/OEE. Pass `records` (every event of the
  // window, incl. Shift Break / Lunch / Dinner) when available so gaps
  // spanning a break aren't counted as stops.
  const source = ensureAbsTimes(records ?? [...prodRecords, ...downRecords]);
  const { totals } = computeWindowMetrics({ records: source, materials, realShiftNames });
  const qty = totals.sheetQty;
  const componentQty = totals.componentQty;
  const componentGood = totals.accepted;
  const componentBad = Math.max(0, componentQty - componentGood);
  const perSheet = qty > 0 ? componentQty / qty : 1;
  const bad = Math.round(componentBad / (perSheet || 1));
  const good = Math.max(0, qty - bad);
  const strokes = source.filter((r) => r.state === "Production" && (r.qty ?? 0) > 0);
  return {
    qty, good, bad, componentQty, componentGood, componentBad,
    passRate: qty > 0 ? Math.round((good / qty) * 100) : 0,
    downCount: source.filter((r) => r.state === "Downtime").length,
    downMins: Math.round(totals.downtimeMins),
    runTimeMins: Math.round(totals.runMins),
    slowLoadingMins: totals.slowLoadingMins,
    minorStopMins: totals.minorStopMins,
    totalTimeMins: totals.totalTimeMins,
    avgCycleSecs: strokes.length
      ? Math.round((totals.runMins * 60) / strokes.length)
      : 0,
    A: totals.availability ?? 0,
    P: totals.performance ?? 100,
    Q: totals.quality ?? 100,
    OEE: totals.oee ?? (totals.availability ?? 0),
    pUnverified: totals.performance == null,
    qUnverified: !source.some((r) => r.quality && r.quality !== "GOOD"),
  };
};

// ─────────────────────────────────────────────────────────────────────────────
// SHARED HOOK ── data loading + OEE computation
// ─────────────────────────────────────────────────────────────────────────────
// Used by both the Part Process Overview card and the full Dashboard so the
// two pages always agree on records, filters and OEE numbers.

export const usePartProcessOEE = () => {
  const time      = useClock();
  const materials = useSelector(selectMaterials);
  const shifts    = useSelector(selectShifts).filter(s => s.status);
  // Read inside loadForRange without making it change identity every render.
  const shiftsRef = useRef(shifts);
  shiftsRef.current = shifts;
  const shiftHistory = useSelector(selectShiftHistory);

  const [records, setRecords]           = useState([]);
  const [loading, setLoading]           = useState(false);
  const [loadProgress, setLoadProgress] = useState({ loaded: 0, total: 0 });

  // ── Date range mode: "today" | "yesterday" | "custom" ─────────────────
  // rangeStart / rangeEnd are ISO UTC strings (from dateUtils).
  // selectedDate is derived from rangeStart for shift-filter logic.
  const [rangeMode,  setRangeMode]  = useState("today");
  const [rangeStart, setRangeStart] = useState(() => getTodayRange().startDate);
  const [rangeEnd,   setRangeEnd]   = useState(() => getTodayRange().endDate);
  // Custom picker values (datetime-local strings "YYYY-MM-DDTHH:mm")
  const [customStart, setCustomStart] = useState(() => formatDateTimeLocal(getTodayRange().startDate));
  const [customEnd,   setCustomEnd]   = useState(() => formatDateTimeLocal(getTodayRange().endDate));
  const [showCustom,  setShowCustom]  = useState(false);

  // selectedDate = calendar date of rangeStart (used for shift-filter & OEE scoping)
  const selectedDate = rangeStart ? new Date(rangeStart).toLocaleDateString("en-CA") : todayStr();
  const isToday = rangeMode === "today";

  const applyRange = useCallback((mode, start, end) => {
    setRangeMode(mode);
    setRangeStart(start);
    setRangeEnd(end);
    setShowCustom(false);
  }, []);

  const handleToday = () => {
    const r = getTodayRange();
    applyRange("today", r.startDate, r.endDate);
  };
  const handleYesterday = () => {
    const r = getYesterdayRange();
    applyRange("yesterday", r.startDate, r.endDate);
  };
  const handleCustomApply = () => {
    if (!customStart || !customEnd) { toast.error("Select both start and end datetime."); return; }
    const s = new Date(customStart).toISOString();
    const e = new Date(customEnd).toISOString();
    if (new Date(e) <= new Date(s)) { toast.error("End must be after start."); return; }
    applyRange("custom", s, e);
  };

  const [selectedShift, setSelectedShift] = useState(
    () => shifts.find(isActiveShift) ?? null
  );

  // selectedShift's timing as it actually applied on selectedDate — not
  // necessarily today's live ShiftConfigs values (see resolveShiftAsOf).
  // Display-only fields (shiftName, color, id) stay off the live
  // `selectedShift` object; only the time-derived computations below read
  // from this.
  const resolvedSelectedShift = useMemo(
    () => (selectedShift ? resolveShiftAsOf(shiftHistory, selectedShift.id, selectedDate, selectedShift) : null),
    [selectedShift, shiftHistory, selectedDate],
  );

  // ── Fetch records for a datetime range from the local DB ────────────────
  // PartProcessEvents (DB3) is kept in sync with FactoryOS by the backend
  // cron (partProcessSync.js). We query EventDate from the UTC day of
  // startISO through the day after endISO (extra day catches overnight-shift
  // records tagged under the previous calendar date), then filter
  // client-side to the exact [rangeStart, rangeEnd] window.
  const loadForRange = useCallback(async (startISO, endISO) => {
    setLoading(true);
    setRecords([]);
    setLoadProgress({ loaded: 0, total: 0 });

    const startDay = new Date(startISO);
    startDay.setUTCHours(0, 0, 0, 0);
    const endDay = new Date(endISO);
    endDay.setUTCHours(0, 0, 0, 0);
    endDay.setUTCDate(endDay.getUTCDate() + 1); // include day after end

    const startDate = startDay.toISOString().slice(0, 10);
    const endDate   = endDay.toISOString().slice(0, 10);

    try {
      const res  = await axios.get(`${PART_PROCESS_API}/records-range`, {
        params: { startDate, endDate },
        withCredentials: true,
      });
      const rows = res.data?.data ?? [];

      if (rows.length > 0) {
        // Client-side filter: keep only records whose startTime falls in [rangeStart, rangeEnd]
        const rStart = new Date(startISO).getTime();
        const rEnd   = new Date(endISO).getTime();

        // EventDate is a plain calendar-date tag (whatever wall-clock date the
        // event actually happened on), not a shift-adjusted "production day" —
        // confirmed directly against the DB. So a record's absolute timestamp
        // is always just EventDate + StartTime, with no date bump needed. An
        // earlier version bumped the date forward for any StartTime before
        // 08:00 assuming EventDate lagged an overnight shift's post-midnight
        // tail — but EventDate was already correct, so that bump pushed the
        // tail's timestamp a full day late, past rEnd, silently dropping it.
        // Shared window rule (utils/partProcessMetrics.js), same as the
        // Production Report: records that START in [rStart, rEnd) — the end
        // is exclusive, so the next day's 08:00:00 event no longer leaks into
        // "today" — and downtime crossing an edge clipped to the window. An
        // empty window stays empty (it used to fall back to every row fetched).
        const mapped = selectWindowRecords(mapWithAbsTimes(rows), rStart, rEnd, shiftsRef.current)
          // FactoryOS occasionally syncs a negative/garbage Duration for a
          // gap-filler placeholder record written at shift-start, before the
          // real finer-grained records supersede it (same exclusion
          // DowntimeReport.jsx applies, confirmed against the DB — a small
          // fraction of rows, all with StartTime = shift-start). Its span is
          // already covered by the real records logged later, so keeping it
          // double-counts that span — it must be dropped entirely, not
          // "corrected" by recomputing a positive duration from Start/End.
          .filter(r => parseDurSecs(r.duration) >= 0);
        setRecords(enrichRecords(mapped));
      } else {
        setRecords([]);
      }
    } catch {
      setRecords([]);
      toast.error("Failed to load production data.");
    } finally {
      setLoading(false);
      setLoadProgress({ loaded: 0, total: 0 });
    }
  }, []);

  const loadToday = useCallback(() => {
    const r = getTodayRange();
    setRangeStart(r.startDate);
    setRangeEnd(r.endDate);
    loadForRange(r.startDate, r.endDate);
  }, [loadForRange]);

  // Reload whenever range changes
  useEffect(() => {
    if (rangeStart && rangeEnd) loadForRange(rangeStart, rangeEnd);
  }, [rangeStart, rangeEnd, loadForRange]);

  // The FactoryOS importer updates PartProcessEvents in the background, on its
  // own 5-minute cron (Backend/cron/factoryOsSync.cron.js). Polling faster than
  // that just re-fetches data that hasn't changed yet, so this matches the
  // sync cadence instead of guessing a shorter interval — same freshness, far
  // fewer redundant /records-range calls hitting the API and DB.
  useEffect(() => {
    if (!rangeStart || !rangeEnd) return undefined;
    const timer = setInterval(() => loadForRange(rangeStart, rangeEnd), 300_000);
    return () => clearInterval(timer);
  }, [rangeStart, rangeEnd, loadForRange]);

  // ── Shift-filtered records ──────────────────────────────────────────────
  const shiftRecords = useMemo(() => {
    if (!selectedShift) return records;
    if (!resolvedSelectedShift?.startTime || !resolvedSelectedShift?.endTime) return [];

    // Shared window rule (utils/partProcessMetrics.js), same as the
    // Production Report and the shift-end email: the shift's configured
    // window on selectedDate (overnight shift ends next day), every event
    // starting in it — incl. Lunch/Dinner-tagged strokes and breaks, which
    // the calculation itself handles — with downtime crossing an edge
    // clipped. (Filtering by the ShiftName tag dropped strokes made during
    // lunch and the first stop of the shift when it was tagged to the
    // previous shift.)
    const ssm = sliceToMins(resolvedSelectedShift.startTime);
    const sem = sliceToMins(resolvedSelectedShift.endTime);
    const w0 = new Date(`${selectedDate}T00:00:00`).getTime() + ssm * 60000;
    const w1 = new Date(`${sem <= ssm ? nextDateStr(selectedDate) : selectedDate}T00:00:00`).getTime() + sem * 60000;
    return selectWindowRecords(records, w0, w1, shifts);
  }, [records, selectedShift, selectedDate, resolvedSelectedShift, shifts]);

  // ── Changeover analysis ─────────────────────────────────────────────────
  // For "All Shifts", use all records; for specific shift, use shiftRecords
  const changeoverRecords = selectedShift ? shiftRecords : records;
  const shiftStartMins = resolvedSelectedShift ? sliceToMins(resolvedSelectedShift.startTime) : null;
  // The shift's own configured lunch/dinner break, resolved as it actually
  // applied on selectedDate — so a changeover spanning the break gets that
  // span netted out instead of the break being double-counted as changeover
  // overrun. (Kept as primitive start/end minutes in the deps below, not the
  // `breakWindowMins` object itself, so a fresh object each render doesn't
  // defeat the memo.)
  const breakStartMins = resolvedSelectedShift?.breakStart ? sliceToMins(resolvedSelectedShift.breakStart) : null;
  const breakEndMins   = resolvedSelectedShift?.breakEnd   ? sliceToMins(resolvedSelectedShift.breakEnd)   : null;
  const breakWindowMins = (breakStartMins != null && breakEndMins != null)
    ? { start: breakStartMins, end: breakEndMins }
    : null;
  const changeovers    = useMemo(
    () => detectChangeovers(changeoverRecords, undefined, shiftStartMins, breakWindowMins),
    [changeoverRecords, shiftStartMins, breakStartMins, breakEndMins],
  );
  const coStats = useMemo(() => changeoverStats(changeovers), [changeovers]);

  // ── OEE — unified computeOEE for both All Shifts + per shift ────────────
  const allShiftOEE = useMemo(() => {
    // For "All Shifts", use all records of the loaded range (window-selected
    // by loadForRange).

    // plannedMins = sum of net production time (shift duration minus
    // configured breaks) of all active shifts, each resolved to the timing
    // that actually applied on selectedDate. This ensures the denominator
    // is correct for "All Shifts" view even on a historical date.
    const plannedMins = shifts.length > 0
      ? shifts.reduce((s, sh) => s + shiftPlannedProductionMins(resolveShiftAsOf(shiftHistory, sh.id, selectedDate, sh)), 0)
      : 480; // fallback to 8 hours if no shifts configured

    // "All Shifts" spans the whole (possibly multi-shift) record set, so it
    // must keep the gap auto-detection (shiftStartMins: null) rather than the
    // closure's current `shiftStartMins`, which belongs to whichever single
    // shift happens to be selected right now (or none).
    return computeOEE({ records, plannedMins, materials, realShiftNames: shifts.map((s) => s.shiftName), shiftStartMins: null });
  }, [records, shifts, materials, shiftHistory, selectedDate]);

  const shiftOEE = useMemo(() => {
    // shiftRecords is already time-filtered to the selected shift's window,
    // including both the selectedDate portion and the D+1 after-midnight portion
    // for overnight shifts (Shift 2: 20:00 D → 08:00 D+1).
    // Use shiftRecords directly — no extra date filter needed here.
    const plannedMins = resolvedSelectedShift ? Math.max(1, shiftPlannedProductionMins(resolvedSelectedShift)) : 480;
    // Pass the known shift boundary (same one detectChangeovers uses above)
    // so the downtime merge doesn't have to guess where the day rolls over —
    // guessing is what let a plain day shift's own records get misread as
    // spilling from the previous day, inflating downtime by ~24h.
    return computeOEE({ records: shiftRecords, plannedMins, materials, realShiftNames: shifts.map((s) => s.shiftName), shiftStartMins });
  }, [shiftRecords, resolvedSelectedShift, materials, shiftStartMins, shifts]);

  // Active OEE values (shift-scoped when a shift is selected)
  const activeOEEData    = selectedShift ? shiftOEE    : allShiftOEE;
  const activeOEE        = activeOEEData.OEE;
  const activeA          = activeOEEData.A;
  const activeP          = activeOEEData.P;
  const activeQ          = activeOEEData.Q;
  const activePUnverified = activeOEEData.pUnverified;
  const activeQUnverified = activeOEEData.qUnverified;

  // Display quantities
  const displayQty          = activeOEEData.qty;
  const displayComponentQty = activeOEEData.componentQty;
  const displayGood         = activeOEEData.good;
  const displayBad          = activeOEEData.bad;
  const displayComponentGood = activeOEEData.componentGood;
  const displayComponentBad  = activeOEEData.componentBad;
  const passR               = activeOEEData.passRate;
  const dMins               = activeOEEData.downMins;
  const activeAvgCycleSecs  = activeOEEData.avgCycleSecs;

  // ── Current model / material lookup ────────────────────────────────────
  // /records-range returns rows ORDER BY EventDate ASC, StartTime ASC (oldest
  // first), so records[]/shiftRecords[] are in ascending order — picking the
  // FIRST array entry (as a naive .find() would) actually returns the OLDEST
  // record of the range, not the latest. Every "most recent" lookup here must
  // instead reduce by parsed timestamp, same as latestRecord below.
  const srcRecords = selectedShift ? shiftRecords : records;
  const parseRecordTs = (r) => {
    if (!r) return null;
    const s = String(r.startTime || "");
    // Full datetime string
    if (s.includes("T") || (s.length > 10 && s.includes(" "))) {
      const t = Date.parse(s);
      if (!Number.isNaN(t)) return t;
    }
    // Combine eventDate + startTime when startTime is time-only
    if (r.eventDate && s) {
      const t = Date.parse(`${r.eventDate}T${s}`);
      if (!Number.isNaN(t)) return t;
    }
    // Fall back to syncedAt if available
    if (r.syncedAt) {
      const t = Date.parse(r.syncedAt);
      if (!Number.isNaN(t)) return t;
    }
    return null;
  };

  const prodRecords = srcRecords.filter(r => r.state === "Production");
  const latestProdRecord = prodRecords.length > 0
    ? prodRecords.reduce((a, b) => (parseRecordTs(a) || 0) > (parseRecordTs(b) || 0) ? a : b)
    : null;
  const curModel = latestProdRecord?.model ?? null;
  const curMat   = curModel ? getMaterialByModel(materials, curModel) : null;
  const curComponentCT = componentCTFromMaster(activeAvgCycleSecs, curMat);

  // Determine running status based on the most recent Production record's timestamp.
  // Rationale: raw DB updates can interleave Downtime/Production rows — using the
  // first array entry made the UI flip to OFFLINE incorrectly. Instead we look
  // for the latest Production record (or fallback to the newest record) and
  // consider the machine running only if that record is Production and
  // occurred within a short recency window.
  let isRunning = false;
  if (srcRecords && srcRecords.length > 0) {
    const nowMs = time.getTime();
    const THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes

    // Latest record of any state
    const latestRecord = srcRecords.reduce((a, b) => (parseRecordTs(a) || 0) > (parseRecordTs(b) || 0) ? a : b);
    const latestRecordTs = parseRecordTs(latestRecord);
    const latestProdTs = parseRecordTs(latestProdRecord);

    // Prefer explicit DB event type: if the latest record is a recent Downtime,
    // the machine is stopped. Otherwise if a recent Production exists treat
    // the machine as running. Fall back to latest-record Production as last resort.
    if (latestRecord && latestRecord.state === "Downtime" && latestRecordTs && (nowMs - latestRecordTs) < THRESHOLD_MS) {
      isRunning = false;
    } else if (latestProdRecord && latestProdTs && (nowMs - latestProdTs) < THRESHOLD_MS) {
      isRunning = true;
    } else if (latestRecord && latestRecord.state === "Production" && latestRecordTs && (nowMs - latestRecordTs) < THRESHOLD_MS) {
      isRunning = true;
    } else {
      isRunning = false;
    }
  }
  // Latest record (any state) for consumers that want to display explicit
  // event-type based status (e.g. "Downtime" → show STOPPED).
  const latestRecord = (srcRecords && srcRecords.length > 0)
    ? srcRecords.reduce((a, b) => (parseRecordTs(a) || 0) > (parseRecordTs(b) || 0) ? a : b)
    : null;

  // ── Shift progress ──────────────────────────────────────────────────────
  const shiftProgress = useMemo(() => {
    if (!selectedShift || !isToday) return null;
    const elapsed = shiftElapsedMins(selectedShift);
    const total   = shiftDurationMins(selectedShift);
    const pct     = total > 0 ? Math.min(100, Math.round((elapsed / total) * 100)) : 0;
    const rem     = Math.max(0, total - elapsed);
    return { elapsed, total, pct, remaining: `${p2(Math.floor(rem / 60))}h ${p2(rem % 60)}m` };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedShift, isToday, time]);

  return {
    time, materials, shifts, shiftHistory,
    records, loading, loadProgress,
    rangeMode, rangeStart, rangeEnd,
    customStart, setCustomStart, customEnd, setCustomEnd, showCustom, setShowCustom,
    selectedDate, isToday,
    applyRange, handleToday, handleYesterday, handleCustomApply,
    selectedShift, setSelectedShift, resolvedSelectedShift,
    loadForRange, loadToday,
    shiftRecords, changeoverRecords, shiftStartMins, changeovers, coStats,
    allShiftOEE, shiftOEE, activeOEEData,
    activeOEE, activeA, activeP, activeQ, activePUnverified, activeQUnverified,
    displayQty, displayComponentQty, displayGood, displayBad,
    displayComponentGood, displayComponentBad, passR, dMins, activeAvgCycleSecs,
    curModel, curMat, curComponentCT, isRunning,
    latestRecord, latestProdRecord,
    shiftProgress,
  };
};
