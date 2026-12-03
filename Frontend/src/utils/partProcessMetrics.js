/**
 * Part Process shift/period metrics — the ONE calculation every Part Process
 * page uses (Production Report, Dashboard/Overview, OEE Report, Analytics,
 * Hourly, Quality, Downtime), so they always agree for the same window.
 * Backend port (shift-end email): Backend/utils/production-logic.js +
 * Backend/services/shift-report.service.js — keep in sync.
 *
 * Rules (decided while reconciling the 30/31-Jul-2026 reports):
 *  - Records are placed on an absolute timeline as EventDate + StartTime
 *    (EventDate is the calendar date the event happened on).
 *  - A window is [start, end): a record belongs to it when it STARTS inside.
 *    A downtime/break event crossing the window edge is clipped to it.
 *  - Placeholder "Production" events (one event spanning > 10 min) are not
 *    strokes and are ignored.
 *  - Lunch/Dinner (break) downtime is scheduled time, not downtime.
 *  - Actual Time is measured from stroke timestamps (machine cycle +
 *    loading within the allowance); slow loading and minor stops are the
 *    same-part gaps beyond it; downtime is merged (overlaps counted once).
 *  - OEE: A = operating / (operating + downtime), P = ideal / operating,
 *    Q = accepted / components; totals are time-weighted.
 */
import { mapDbRecord } from "./mapDbRecord.js";
import {
  enrichRecords,
  detectChangeovers,
  changeoverStats,
  parseDurSecs,
  STD_CHANGEOVER_MINS,
  isPunchingPart,
  mergedStateMins,
  measureStrokeTime,
  isPlaceholderStroke,
} from "./productionLogic.js";
import { getMaterialByModel } from "../redux/slices/masterConfigSlice.js";

export const pad = (n) => (n < 10 ? "0" + n : "" + n);
export const fmtYMD = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fmtAbs = (ms, timeStr) =>
  ms ? `${fmtYMD(new Date(ms))} ${timeStr || ""}`.trim() : timeStr || "—";
// Epoch ms (built from local midnight + time of day) → "HH:MM:SS"
export const fmtClock = (ms) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};
// seconds-of-day from "HH:MM:SS" / "...THH:MM:SS" / "... HH:MM:SS"
export const todSecs = (t) => {
  if (!t) return null;
  const s = String(t);
  let tp = s;
  if (s.includes("T")) tp = s.split("T")[1];
  else if (s.length > 10 && s.includes(" ")) tp = s.split(" ")[1];
  const [h, m, sec] = tp.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 3600 + m * 60 + (sec || 0);
};

export const MACHINE_POWER_KW = 5; // default machine power assumption

/** Calendar dates ("YYYY-MM-DD") touched by [startMs, endMs) — what to fetch. */
export const datesInRange = (startMs, endMs) => {
  const dates = [];
  const cur = new Date(startMs);
  cur.setHours(0, 0, 0, 0);
  const last = new Date(endMs - 1000);
  last.setHours(0, 0, 0, 0);
  while (cur <= last) {
    dates.push(fmtYMD(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return dates;
};

/** Raw /records-range rows → mapped records with _absMs/_absMsEnd/_prodDay/eventDate. */
export const mapWithAbsTimes = (dbRows) =>
  dbRows.map((row, i) => {
    const date = String(row.EventDate).slice(0, 10);
    const midnight = new Date(date + "T00:00:00").getTime();
    const r = { ...mapDbRecord(row, i), eventDate: date };
    const tod = todSecs(r.startTime);
    const todEnd = todSecs(r.endTime);
    const absMs = tod === null ? null : midnight + tod * 1000;
    let absMsEnd = null;
    if (absMs !== null && todEnd !== null) {
      absMsEnd = midnight + todEnd * 1000;
      if (absMsEnd < absMs) absMsEnd += 86400000;
    }
    return { ...r, _prodDay: date, _absMs: absMs, _absMsEnd: absMsEnd };
  });

/**
 * Adds _absMs/_absMsEnd (EventDate + time, local midnight) to records that
 * don't have them yet — for pages whose fetch didn't compute them.
 */
export const ensureAbsTimes = (records) =>
  records.map((r) => {
    if (r._absMs != null && r._absMsEnd != null) return r;
    const date = String(r.eventDate || r._prodDay || "").slice(0, 10);
    if (!date) return r;
    const midnight = new Date(date + "T00:00:00").getTime();
    const tod = todSecs(r.startTime);
    const todEnd = todSecs(r.endTime);
    const absMs = r._absMs ?? (tod === null ? null : midnight + tod * 1000);
    let absMsEnd = null;
    if (absMs !== null && todEnd !== null) {
      absMsEnd = new Date(new Date(absMs).setHours(0, 0, 0, 0)).getTime() + todEnd * 1000;
      if (absMsEnd < absMs) absMsEnd += 86400000;
    }
    return { ...r, _prodDay: r._prodDay || date, _absMs: absMs, _absMsEnd: absMsEnd };
  });

/** Name of the active configured shift running at epoch ms (local time). */
export const shiftAt = (ms, shifts = []) => {
  const d = new Date(ms);
  const mins = d.getHours() * 60 + d.getMinutes();
  const toM = (t) => {
    const [h, m] = String(t || "0:0").split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  return shifts.find((s) => {
    if (!s.status) return false;
    const a = toM(s.startTime);
    const b = toM(s.endTime);
    return a < b ? mins >= a && mins < b : mins >= a || mins < b;
  })?.shiftName;
};

/**
 * Records belonging to [startMs, endMs): those that START inside it, plus
 * downtime/break events crossing an edge, clipped to the window (and
 * re-tagged to the shift running at the window start). Production strokes
 * are never clipped. Sorted oldest first.
 */
export const selectWindowRecords = (records, startMs, endMs, shifts = []) =>
  records
    .map((r) => {
      if (r.state === "Production" || r._absMs == null || r._absMsEnd == null) return r;
      let out = r;
      if (r._absMs < startMs && r._absMsEnd > startMs) {
        out = {
          ...out,
          startTime: fmtClock(startMs),
          eventDate: fmtYMD(new Date(startMs)),
          _absMs: startMs,
          shift: shiftAt(startMs, shifts) || r.shift,
          _clipped: true,
        };
      }
      if (out._absMs < endMs && out._absMsEnd > endMs) {
        out = { ...out, endTime: fmtClock(endMs), _absMsEnd: endMs, _clipped: true };
      }
      if (out._clipped) {
        const secs = Math.round((out._absMsEnd - out._absMs) / 1000);
        out.duration = `${pad(Math.floor(secs / 3600))}:${pad(Math.floor(secs / 60) % 60)}:${pad(secs % 60)}`;
      }
      return out;
    })
    .filter(
      (r) =>
        r._absMs != null &&
        r._absMs >= startMs &&
        r._absMs < endMs &&
        parseDurSecs(r.duration) <= 86400,
    )
    .sort((a, b) => a._absMs - b._absMs);

/** True for events that are scheduled break time (Shift Break, or tagged Lunch/Dinner). */
export const isBreakRecord = (r, realShiftNames = []) =>
  r.state === "Shift Break" ||
  (r.state !== "Production" && realShiftNames.length > 0 && !!r.shift && r.shift !== "—" && !realShiftNames.includes(r.shift));

/* ==================================================================
 * 4. Aggregation: raw records -> per-part summary rows
 * ================================================================== */
export const aggregateRecords = (
  records,
  materials,
  qualityByPartName = {},
  plans = [],
  realShiftNames = [],
  queryDateFrom = null,
  queryDateTo = null,
) => {
  if (!records.length) return [];

  // Enrich first — classifies Downtime >= 10 min as "Idle". Placeholder
  // "Production" events (one event spanning many minutes or hours, e.g.
  // 08:00 → 01:17 next day) are not strokes — they're dropped so they can't
  // fake a row, a quantity or a Completed time.
  const sorted = [...enrichRecords(records)]
    .filter((r) => !isPlaceholderStroke(r))
    .sort((a, b) => (a._absMs ?? 0) - (b._absMs ?? 0));

  // Lunch/Dinner-tagged events: a stroke made during the break belongs to
  // the real shift around it; a downtime/break event tagged Lunch/Dinner IS
  // the scheduled break, so it's kept only as context for gap measurement
  // and never counted as downtime. Shift Break events are scheduled too.
  const isBreakShift = (s) =>
    realShiftNames.length > 0 && !!s && s !== "—" && !realShiftNames.includes(s);
  const firstRealShift = sorted.find((r) => !isBreakShift(r.shift))?.shift ?? null;
  let lastRealShift = null;
  const normalized = sorted.map((r) => {
    if (!isBreakShift(r.shift)) {
      lastRealShift = r.shift;
      return r.state === "Shift Break" ? { ...r, _isBreak: true } : r;
    }
    const shift = lastRealShift || firstRealShift || r.shift;
    return r.state === "Production" ? { ...r, shift } : { ...r, shift, _isBreak: true };
  });
  const grouped = normalized.filter((r) => !r._isBreak);

  // Downtime events do not carry a model. Give each stop to the part that
  // ran before it in the same shift; a stop before the shift's first part
  // (e.g. 08:00–08:57 while nobody was running) goes to the part that ran
  // next, instead of being dropped as UNKNOWN. Last resort: the nearest
  // part in any shift (taking that part's shift too).
  const isStroke = (r) => r.state === "Production" && r.model;
  const before = [];
  const after = [];
  {
    const last = new Map();
    let any = null;
    grouped.forEach((r, i) => {
      before[i] = { same: last.get(r.shift), any };
      if (isStroke(r)) { last.set(r.shift, r); any = r; }
    });
    const next = new Map();
    any = null;
    for (let i = grouped.length - 1; i >= 0; i--) {
      const r = grouped[i];
      after[i] = { same: next.get(r.shift), any };
      if (isStroke(r)) { next.set(r.shift, r); any = r; }
    }
  }
  const enriched = grouped.map((r, i) => {
    if (r.state === "Production" || r.model) return r;
    const src = before[i].same || after[i].same || before[i].any || after[i].any;
    return src ? { ...r, model: src.model, sapCode: src.sapCode, shift: src.shift } : r;
  });

  const map = {};
  enriched.forEach((r) => {
    const mat = getMaterialByModel(materials, r.model);
    const sapCode = mat?.sapCode || r.sapCode || "UNKNOWN";
    const day = r._prodDay || null;
    const shift = r.shift || "—";
    // Group by production day + shift + SAP code — matches how a Plan is
    // actually scoped (SapCode+MachineName+PlanDate+Shift), instead of
    // collapsing the whole queried range into one row per part.
    const key = `${day}|${shift}|${sapCode}`;

    if (!map[key]) {
      map[key] = {
        sapCode,
        model: r.model,
        shift,
        itemDescription: mat?.partName || r.model || "-",
        definedCycleTime: mat?.definedComponentCycleTime || 0,
        stdChangeoverTime: STD_CHANGEOVER_MINS,
        dateFrom: day,
        dateTo: day,
        startedAtMs: r._absMs ?? null,
        completedAtMs: r._absMsEnd ?? r._absMs ?? null,
        startedAt: r.startTime || "",
        completedAt: r.endTime || r.startTime || "",
        planQty: 0,
        actualQty: 0,
        goodQty: 0,
        downtimeCount: 0, // brief downtime (<5m)
        idleCount: 0, // idle (>=5m)
        cycleSecs: [],
        productionEvents: 0,
        rawRecords: [],
        runSecs: 0,
        slowLoadingSecs: 0,
        unloggedStopSecs: 0,
        unloggedStops: [],
      };
    }

    const g = map[key];
    g.rawRecords.push(r);
    if (
      r._absMs != null &&
      (g.startedAtMs == null || r._absMs < g.startedAtMs)
    ) {
      g.startedAtMs = r._absMs;
      g.startedAt = r.startTime || "";
    }
    const recordEndMs = r._absMsEnd ?? r._absMs;
    if (
      recordEndMs != null &&
      (g.completedAtMs == null || recordEndMs > g.completedAtMs)
    ) {
      g.completedAtMs = recordEndMs;
      g.completedAt = r.endTime || r.startTime || "";
    }

    if (r.state === "Production") {
      g.actualQty += r.qty ?? 0;
      if (r.quality === "GOOD") g.goodQty += r.qty ?? 0;
      const dur = parseDurSecs(r.duration);
      // Only count this as a real cycle sample if it actually produced
      // something — a Production-state event with 0 parts (e.g. a sync-gap
      // placeholder covering an outage window) has no completed cycle to
      // measure, so its duration must not drag the cycle-time average.
      if (dur > 0 && (r.qty ?? 0) > 0) g.cycleSecs.push(dur);
      g.productionEvents++;
    } else if (r.effectiveState === "Idle") {
      g.idleCount += 1;
    } else if (r.effectiveState === "Downtime") {
      g.downtimeCount += 1;
    }
  });

  // ---- Measured time from the stroke timestamps ----
  //  Actual Time   = machine cycle time of each real stroke + the gap before
  //                  it up to the part's loading/unloading allowance.
  //  Slow loading / minor stop (unlogged) = the same-part gap beyond the allowance
  //                  (gap <= 1 min / > 1 min) that the machine logged as
  //                  neither production nor downtime.
  // Measured on `normalized` (break events included) so a gap that spans a
  // break, any downtime or another part's strokes is never counted.
  const rowKeyOf = (r) => {
    const mat = getMaterialByModel(materials, r.model);
    return `${r._prodDay || null}|${r.shift || "—"}|${mat?.sapCode || r.sapCode || "UNKNOWN"}`;
  };
  const measured = measureStrokeTime(
    normalized,
    (stroke) => getMaterialByModel(materials, stroke.model)?.pncLoadingUnloading,
  );
  measured.strokes.forEach(({ stroke, runSecs }) => {
    const g = map[rowKeyOf(stroke)];
    if (g) g.runSecs += runSecs;
  });
  measured.gaps.forEach((gap) => {
    const g = map[rowKeyOf(gap.stroke)];
    if (!g) return;
    g.runSecs += gap.withinSecs;
    if (gap.isStop) {
      g.unloggedStopSecs += gap.overSecs;
      g.unloggedStops.push(gap);
    } else {
      g.slowLoadingSecs += gap.overSecs;
    }
  });

  // ---- Resolve planned qty per group, consuming at most one plan each ----
  // Plans aren't reliably tagged to a real shift (many legacy rows use a
  // stale value that matches no configured shift — see PlanningConfig's
  // shift dropdown fix), so an exact date+shift+SAP match is tried first,
  // falling back to any plan matching only on date+SAP code ("All Shifts"
  // or an unrecognized legacy value). Each plan is consumed by at most one
  // group: fanning one plan's qty into every shift that produced the same
  // part that day would double-count it, so instead a leftover, unmatched
  // plan becomes its own "planned but not yet produced" row below.
  // Bounded to the queried date range — otherwise every plan ever entered
  // (past or far future) would surface here, not just the ones relevant to
  // what's currently being viewed.
  const availablePlans = plans
    .filter((p) => p.status !== false && p.status !== 0)
    .filter(
      (p) =>
        (!queryDateFrom || p.planDate >= queryDateFrom) &&
        (!queryDateTo || p.planDate <= queryDateTo),
    )
    .map((p) => ({ ...p, _used: false }));

  const consumePlan = (day, shift, sapCode) => {
    let p = availablePlans.find(
      (c) =>
        !c._used &&
        c.sapCode === sapCode &&
        c.planDate === day &&
        c.shift === shift,
    );
    if (!p) {
      p = availablePlans.find(
        (c) =>
          !c._used &&
          c.sapCode === sapCode &&
          c.planDate === day &&
          (c.shift === "All Shifts" || !realShiftNames.includes(c.shift)),
      );
    }
    if (p) p._used = true;
    return p;
  };

  const producedRows = Object.values(map)
    .filter((row) => row.sapCode !== "UNKNOWN")
    .map((row, idx) => {
      const avgCycleSecs =
        row.cycleSecs.length > 0
          ? Math.round(
              row.cycleSecs.reduce((a, b) => a + b, 0) / row.cycleSecs.length,
            )
          : row.definedCycleTime;

      const cos = detectChangeovers(row.rawRecords);
      const coSt = changeoverStats(cos);
      // Merge overlapping/duplicate Downtime & Idle records before summing —
      // raw sync data nests a coarse gap-filler record around several
      // finer-grained sub-records covering the same span, so naive
      // per-record summation double/triple-counts that overlap.
      const downtimeSecs = mergedStateMins(row.rawRecords, "Downtime") * 60;
      const idleSecs = mergedStateMins(row.rawRecords, "Idle") * 60;
      const downMins = Math.round(downtimeSecs / 60);
      const idleMins = Math.round(idleSecs / 60);
      const slowLoadingMins = Math.round(row.slowLoadingSecs / 6) / 10;
      const unloggedStopMins = Math.round(row.unloggedStopSecs / 6) / 10;
      const lossMins =
        downMins + idleMins + coSt.overrunMins + slowLoadingMins + unloggedStopMins;

      // --- Punching component metrics ---
      const matForRow = getMaterialByModel(materials, row.model);
      const punching = isPunchingPart(matForRow);
      const noOfSheet = Number(matForRow?.noOfSheet) || 0;
      const compPerSheet = Number(matForRow?.actualComponentsPerSheet) || 0;
      const loadUnload = Number(matForRow?.pncLoadingUnloading) || 0;

      const sheetCT =
        punching && noOfSheet > 0
          ? Math.round((avgCycleSecs / noOfSheet) * 100) / 100
          : avgCycleSecs;
      // Actual CT = (machine cycle time + load/unload allowance) spread across
      // every component produced per machine cycle (comps/sheet × sheets/cycle).
      const compCT =
        punching && compPerSheet > 0 && noOfSheet > 0
          ? Math.round(
              ((avgCycleSecs + loadUnload) / (compPerSheet * noOfSheet)) * 100,
            ) / 100
          : null;

      // Total Components Produced = (sheets × comps/sheet) × machine sheet count
      const compQty =
        punching && noOfSheet > 0 && compPerSheet > 0
          ? Math.round(noOfSheet * compPerSheet * row.actualQty)
          : row.actualQty;

      // Plan Qty comes from the Planning Configuration upload when available
      // (matched to this exact date+shift, see consumePlan above); otherwise
      // falls back to a +5% estimate over components produced.
      const matchedPlan = consumePlan(row.dateFrom, row.shift, row.sapCode);
      const plannedQty = matchedPlan ? Number(matchedPlan.targetQty) || 0 : 0;
      const planQty = plannedQty > 0 ? plannedQty : Math.ceil(compQty * 1.05);
      const planQtyFromConfig = plannedQty > 0;

      // ============================================================
      // OEE  — all quantities in COMPONENT units (per spec)
      // ------------------------------------------------------------
      //   Actual Component CT  = per-component actual cycle time.
      //     punching → compCT ; non-punching → machine CT (1 sheet = 1 comp)
      //   Available Time = Plan Qty       × Defined CT
      //   Actual Time    = Actual Prod    × Actual CT
      //
      //   A% = (Available Time - Downtime) / Available Time
      //   P% = (Actual Components × Defined CT) / Net Operating Time
      //   Q% = Accepted Qty  / Actual Qty
      // ============================================================
      const actualCompCT = compCT != null ? compCT : avgCycleSecs;

      const availableTimeSecs = planQty * row.definedCycleTime; // Plan Qty × Defined CT
      // Actual Time is MEASURED from the stroke timestamps (machine cycles +
      // loading within the allowance) — not Actual Prod × Actual CT, which
      // over-counted duplicate strokes and averaged-in long/overlapping ones.
      const actualTimeSecs = row.runSecs;
      const reqTimeMins = Math.round(availableTimeSecs / 60); // "Required / Available Time"
      const actualTimeMins = Math.round(actualTimeSecs / 6) / 10; // "Actual Time"

      // --- Rejected / Accepted (component units) ---
      // Prefer the quality-log batch count; fall back to the GOOD flag ratio.
      const compMultiplier =
        compQty > 0 && row.actualQty > 0 ? compQty / row.actualQty : 1;
      const fallbackRejects = Math.round(
        (row.actualQty - row.goodQty) * compMultiplier,
      );
      const logRejects =
        qualityByPartName[row.itemDescription ?? ""]?.rejected ??
        qualityByPartName[
          getMaterialByModel(materials, row.model)?.partName ?? ""
        ]?.rejected;
      const rejects = logRejects != null ? logRejects : fallbackRejects;
      const accepted = Math.max(0, compQty - rejects);

      const totalDowntimeSecs = downtimeSecs + idleSecs;
      const totalDowntimeMins = Math.round(totalDowntimeSecs / 60);

      // ============================================================
      // OEE from MEASURED time (independent of Plan Qty):
      //   Operating Time = Actual Time + Slow Loading + Minor Stops
      //                    (machine was meant to run; speed losses included)
      //   A% = Operating Time / (Operating Time + Downtime)
      //   P% = Ideal Time / Operating Time,  Ideal = Components × Standard CT
      //        (= Standard CT ÷ real time per component). No Standard CT → N/A.
      //   Q% = Accepted / Components
      //   OEE = A × P × Q  (= good ideal time ÷ Total Time)
      // ============================================================
      const operatingSecs =
        row.runSecs + row.slowLoadingSecs + row.unloggedStopSecs;
      const idealSecs = compQty * row.definedCycleTime;
      const hasStdCT = row.definedCycleTime > 0;
      const A =
        operatingSecs + totalDowntimeSecs > 0
          ? operatingSecs / (operatingSecs + totalDowntimeSecs)
          : null;
      const P =
        hasStdCT && operatingSecs > 0 ? Math.min(1, idealSecs / operatingSecs) : null;
      const Q = compQty > 0 ? Math.min(1, accepted / compQty) : null;
      // Kept for the formula tooltip / back-compat consumers.
      const netOperatingSecs = operatingSecs;

      const pct = (x) => (x == null ? null : Math.round(x * 1000) / 10);
      const availability = compQty > 0 ? pct(A) : null;
      const performance = compQty > 0 ? pct(P) : null;
      const quality = pct(Q);
      // From the unrounded fractions (same as the email's oeeFromTimes).
      const oee =
        availability != null && performance != null && quality != null
          ? pct(A * P * Q)
          : null;

      const goodComp = accepted;

      // Energy
      const idealEnergyWh = Math.round(
        (planQty * row.definedCycleTime * MACHINE_POWER_KW) / 3600,
      );
      const actualEnergyWh = Math.round(
        (row.actualQty * avgCycleSecs * MACHINE_POWER_KW) / 3600,
      );

      return {
        srNo: idx + 1,
        dateFrom: row.dateFrom,
        dateTo: row.dateTo,
        date: row.dateFrom, // back-compat
        startedAt: fmtAbs(row.startedAtMs, row.startedAt),
        completedAt: fmtAbs(row.completedAtMs, row.completedAt),
        sapCode: row.sapCode,
        itemDescription: row.itemDescription,
        sheetSapCode: matForRow?.sheetSapCode || "",
        sheetDescription: matForRow?.sheetDescription || "",
        model: row.model,
        shift: row.shift,
        isGhost: false,
        planQty,
        planQtyFromConfig,
        actualQty: row.actualQty, // Sheet Qty
        isPunching: punching,
        componentQty: compQty, // PRIMARY production count
        goodComponentQty: goodComp,
        componentCycleTime: compCT,
        reqTimeMins,
        actualTimeMins,
        definedCycleTime: row.definedCycleTime,
        sheetCycleTime: sheetCT,
        machineCycleSecs: avgCycleSecs,
        noOfSheet,
        compPerSheet,
        loadUnload,
        stdChangeoverTime: row.stdChangeoverTime,
        actualChangeoverTime: Math.round(coSt.totalMins * 10) / 10,
        plannedChangeovers: coSt.count,
        actualChangeovers: coSt.count,
        coOverrunMins: coSt.overrunMins,
        coOverrunCount: coSt.overrunCount,
        idleMins,
        downMins,
        totalDowntimeMins,
        slowLoadingMins,
        unloggedStopMins,
        totalTimeMins:
          Math.round(
            (actualTimeMins + totalDowntimeMins + slowLoadingMins + unloggedStopMins) * 10,
          ) / 10,
        unloggedStopCount: row.unloggedStops.length,
        unloggedStops: row.unloggedStops.map((s) => ({
          from: fmtClock(s.startMs),
          to: fmtClock(s.endMs),
          mins: Math.round(s.gapSecs / 6) / 10,
        })),
        rejects,
        accepted,
        lossMins,
        oee,
        availability,
        performance,
        quality,
        // Inputs for the time-weighted TOTAL row (seconds).
        operatingSecs,
        // Capped at this row's operating time, so one part with a wrong
        // (too slow) Standard CT can't inflate the shift's P and hide other
        // parts' speed losses.
        idealSecs: hasStdCT ? Math.min(idealSecs, operatingSecs) : 0,
        perfOperatingSecs: hasStdCT ? operatingSecs : 0,
        downtimeTotalSecs: totalDowntimeSecs,
        idealEnergyWh,
        actualEnergyWh,
        // OEE breakdown inputs (component units) — surfaced in the UI
        actualCompCT,
        availableTimeSecs,
        actualTimeSecs,
        netOperatingSecs,
        downtimeSecs,
        idleSecs,
        goodQty: row.goodQty,
      };
    });

  // ---- Plans with no matching actual production become their own rows —
  // "planned, not yet produced" — instead of being silently dropped or
  // folded into another part's numbers. Every field the table can't know
  // without actual data stays zeroed/blank; `isGhost` lets the table render
  // those as "—"/"Not Stated" instead of misleading zeros.
  const ghostRows = availablePlans
    .filter((p) => !p._used)
    .map((p, i) => ({
      srNo: producedRows.length + i + 1,
      dateFrom: p.planDate,
      dateTo: p.planDate,
      date: p.planDate,
      startedAt: "Not Stated",
      completedAt: "",
      sapCode: p.sapCode,
      itemDescription: p.partName || p.sapCode,
      sheetSapCode: "",
      sheetDescription: "",
      model: null,
      shift: p.shift,
      isGhost: true,
      planQty: Number(p.targetQty) || 0,
      planQtyFromConfig: true,
      actualQty: 0,
      isPunching: false,
      componentQty: 0,
      goodComponentQty: 0,
      componentCycleTime: null,
      reqTimeMins: 0,
      actualTimeMins: 0,
      definedCycleTime: 0,
      sheetCycleTime: 0,
      machineCycleSecs: 0,
      noOfSheet: 0,
      compPerSheet: 0,
      loadUnload: 0,
      stdChangeoverTime: STD_CHANGEOVER_MINS,
      actualChangeoverTime: 0,
      plannedChangeovers: 0,
      actualChangeovers: 0,
      coOverrunMins: 0,
      coOverrunCount: 0,
      idleMins: 0,
      downMins: 0,
      totalDowntimeMins: 0,
      slowLoadingMins: 0,
      unloggedStopMins: 0,
      totalTimeMins: 0,
      unloggedStopCount: 0,
      unloggedStops: [],
      rejects: 0,
      accepted: 0,
      lossMins: 0,
      oee: null,
      availability: null,
      performance: null,
      quality: null,
      operatingSecs: 0,
      idealSecs: 0,
      perfOperatingSecs: 0,
      downtimeTotalSecs: 0,
      idealEnergyWh: 0,
      actualEnergyWh: 0,
      actualCompCT: 0,
      availableTimeSecs: 0,
      actualTimeSecs: 0,
      netOperatingSecs: 0,
      downtimeSecs: 0,
      idleSecs: 0,
      goodQty: 0,
    }));

  return [...producedRows, ...ghostRows];
};

// Time-weighted A / P / Q / OEE over a set of rows — the shift/period figure
// (NOT an average of row percentages, which let unproduced or tiny rows
// drag it around). Same formulas as each row, on summed times:
//   A = Σ operating / Σ (operating + downtime)
//   P = Σ ideal / Σ operating   (rows with a Standard CT only)
//   Q = Σ accepted / Σ components
export const weightedOee = (rows) => {
  const s = (f) => rows.reduce((acc, r) => acc + (Number(f(r)) || 0), 0);
  const op = s((r) => r.operatingSecs);
  const dt = s((r) => r.downtimeTotalSecs);
  const ideal = s((r) => r.idealSecs);
  const perfOp = s((r) => r.perfOperatingSecs);
  const comp = s((r) => r.componentQty);
  const acc = s((r) => r.accepted);
  const A = op + dt > 0 ? op / (op + dt) : null;
  const P = perfOp > 0 ? Math.min(1, ideal / perfOp) : null;
  const Q = comp > 0 ? Math.min(1, acc / comp) : null;
  const pct = (x) => (x == null ? null : Math.round(x * 1000) / 10);
  return {
    availability: pct(A),
    performance: pct(P),
    quality: pct(Q),
    oee: A != null && P != null && Q != null ? pct(A * P * Q) : null,
  };
};

/**
 * One-call metrics for a record set (already window-selected): per-part rows
 * (aggregateRecords) + time-weighted totals. This is what every page should
 * show for the window — Components, Actual (run) time, Downtime, Slow
 * Loading, Minor Stops, Total Time and A/P/Q/OEE.
 */
export const computeWindowMetrics = ({
  records,
  materials,
  realShiftNames = [],
  qualityByPartName = {},
  plans = [],
  dateFrom = null,
  dateTo = null,
}) => {
  const rows = aggregateRecords(records, materials, qualityByPartName, plans, realShiftNames, dateFrom, dateTo);
  const produced = rows.filter((r) => !r.isGhost);
  const sum = (f) => produced.reduce((s, r) => s + (Number(f(r)) || 0), 0);
  const r1 = (v) => Math.round(v * 10) / 10;
  const w = weightedOee(produced);
  return {
    rows,
    totals: {
      componentQty: sum((r) => r.componentQty),
      sheetQty: sum((r) => r.actualQty),
      accepted: sum((r) => r.accepted),
      rejects: sum((r) => r.rejects),
      runMins: r1(sum((r) => r.actualTimeSecs) / 60),
      downtimeMins: r1(sum((r) => r.downtimeTotalSecs) / 60),
      slowLoadingMins: r1(sum((r) => r.slowLoadingMins)),
      minorStopMins: r1(sum((r) => r.unloggedStopMins)),
      totalTimeMins: r1(sum((r) => r.totalTimeMins)),
      ...w,
    },
  };
};
