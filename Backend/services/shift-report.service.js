/**
 * Builds the per-model production/OEE breakdown for one shift occurrence,
 * used by the shift-end email report cron. Mirrors ProductionReport.jsx's
 * aggregation, plus merges in PartProcessQualityLog (Accepted/Rejected) the
 * same way Frontend/src/pages/PartProcess/ProductionReport.jsx does.
 */
import {
  aggregateRecords, mapDbRecord, enrichRecords, detectChangeovers, parseDurSecs,
  isPlaceholderStroke, fmtClockUtc, mergedStateMins, oeeFromTimes, weightedOee,
} from "../utils/production-logic.js";

// "HH:MM" -> minutes since midnight
const toMins = (hhmm) => {
  const [h, m] = String(hhmm || "0:0").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

const MATERIAL_SELECT = `
  SELECT
    Id AS id, SapCode AS sapCode, PartName AS partName,
    NoOfSheet AS noOfSheet, ActualComponentsPerSheet AS actualComponentsPerSheet,
    PncLoadingUnloading AS pncLoadingUnloading, DefinedComponentCycleTime AS definedComponentCycleTime,
    SheetSapCode AS sheetSapCode, SheetDescription AS sheetDescription,
    Weight AS weight, ScrapWeight AS scrapWeight,
    Status AS status
  FROM MaterialConfigs WHERE Status = 1`;

// "HH:MM:SS" -> seconds since midnight
const toSecs = (hms) => {
  const [h, m, s] = String(hms || "0:0:0").split(":").map(Number);
  return (h || 0) * 3600 + (m || 0) * 60 + (s || 0);
};
const pad2 = (n) => String(n).padStart(2, "0");
const dayOf = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
// All times below are epoch ms built as UTC-midnight + time of day, so they
// format back with fmtClockUtc and never depend on the server's timezone.
const utcMidnight = (day) => Date.parse(`${day}T00:00:00Z`);

/**
 * The shift occurrence's records, selected the way the Production Report
 * page selects them: every event (any ShiftName, incl. Lunch/Dinner) whose
 * start falls in the shift's configured window — e.g. Shift 1 = dateStr
 * 08:00 → 20:00, Shift 2 = dateStr 20:00 → next day 08:00. A downtime/break
 * event crossing the window edge is clipped to it (and re-tagged to the
 * shift running at that edge) instead of dropped.
 */
export const selectShiftWindowRecords = (eventRows, shiftConfigs, shiftConfig, dateStr) => {
  const startSecs = toSecs(shiftConfig.StartTime);
  let endSecs = toSecs(shiftConfig.EndTime);
  if (endSecs <= startSecs) endSecs += 86400;
  const W0 = utcMidnight(dateStr) + startSecs * 1000;
  const W1 = utcMidnight(dateStr) + endSecs * 1000;
  const fmtDur = (secs) => `${pad2(Math.floor(secs / 3600))}:${pad2(Math.floor(secs / 60) % 60)}:${pad2(secs % 60)}`;
  const shiftAt = (ms) => {
    const mins = Math.floor((ms - utcMidnight(new Date(ms).toISOString().slice(0, 10))) / 60000);
    return shiftConfigs.find((s) => {
      const a = toMins(s.StartTime);
      const b = toMins(s.EndTime);
      return a < b ? mins >= a && mins < b : mins >= a || mins < b;
    })?.ShiftName;
  };

  return eventRows
    .map((row) => {
      const day = dayOf(row.EventDate);
      const r = mapDbRecord(row);
      const absMs = utcMidnight(day) + toSecs(r.startTime) * 1000;
      let absEnd = utcMidnight(day) + toSecs(r.endTime || r.startTime) * 1000;
      if (absEnd < absMs) absEnd += 86400000;
      let out = { ...r, eventDate: day, _absMs: absMs, _absMsEnd: absEnd };
      if (out.state !== "Production") {
        if (out._absMs < W0 && out._absMsEnd > W0) {
          out = { ...out, startTime: fmtClockUtc(W0), _absMs: W0, shift: shiftAt(W0) || out.shift, _clipped: true };
        }
        if (out._absMs < W1 && out._absMsEnd > W1) {
          out = { ...out, endTime: fmtClockUtc(W1), _absMsEnd: W1, _clipped: true };
        }
        if (out._clipped) out.duration = fmtDur(Math.round((out._absMsEnd - out._absMs) / 1000));
      }
      return out;
    })
    .filter((r) => r._absMs >= W0 && r._absMs < W1 && parseDurSecs(r.duration) <= 86400)
    .sort((a, b) => a._absMs - b._absMs);
};

// ── Quality log aggregated by part name (MAX inspected, SUM rejected) ───────
const buildQualityByPartName = (qLogRows) => {
  const map = {};
  qLogRows.forEach((e) => {
    const key = e.PartName || e.Model || "";
    if (!key) return;
    if (!map[key]) map[key] = { inspected: 0, rejected: 0 };
    map[key].inspected = Math.max(map[key].inspected, e.InspectedQty ?? 0);
    map[key].rejected  += e.RejectedQty ?? 0;
  });
  return map;
};

/**
 * @param pool         mssql connection pool (global.pool3)
 * @param shift        { id, shiftName, startTime, endTime }
 * @param dateStr      "YYYY-MM-DD" — the production day this shift occurrence belongs to
 * @returns { shiftName, date, rows, totals, downtimeBreakdown } or null if no production data
 */
export const buildShiftReport = async (pool, shift, dateStr) => {
  const [eventsRes, materialsRes, qLogRes, dtLogRes, plansRes, shiftsRes] = await Promise.all([
    // This day + the next, every ShiftName — narrowed to the shift's time
    // window by selectShiftWindowRecords below (an overnight shift's
    // post-midnight part is filed under the next calendar date).
    pool.request()
      .input("date", dateStr)
      .query(`
        SELECT EventId, EventDate, ShiftName, EventType, Barcode, StartTime, EndTime, Duration, PartsQty, PartsQuality
        FROM PartProcessEvents
        WHERE EventDate BETWEEN @date AND DATEADD(day, 1, CAST(@date AS date)) AND Status = 1
      `),
    pool.request().query(MATERIAL_SELECT),
    pool.request()
      .input("date", dateStr)
      .input("shiftName", shift.shiftName)
      .query(`
        SELECT PartName, Model, InspectedQty, RejectedQty
        FROM PartProcessQualityLog
        WHERE EventDate = @date AND ShiftName = @shiftName
      `),
    pool.request()
      .input("date", dateStr)
      .input("shiftName", shift.shiftName)
      .query(`
        SELECT ReasonName, Category, Duration, IsChangeover
        FROM PartProcessDowntimeLog
        WHERE EventDate = @date AND ShiftName = @shiftName
      `),
    pool.request()
      .input("date", dateStr)
      .query(`
        SELECT SapCode AS sapCode, PartName AS partName, TargetQty AS targetQty, Shift AS shift, Status AS status
        FROM ProductionPlans
        WHERE PlanDate = @date AND Status = 1
      `),
    pool.request().query(`SELECT ShiftName, StartTime, EndTime, BreakStart, BreakEnd FROM ShiftConfigs WHERE Status = 1`),
  ]);

  const materials = materialsRes.recordset;
  const plans = plansRes.recordset;
  const realShiftNames = shiftsRes.recordset.map((s) => s.ShiftName);

  // This shift's own config row — resolves the shift's actual start time and
  // configured lunch/dinner break, so detectChangeovers/mergedDurationMins
  // below get a known boundary instead of guessing (which can misfire and
  // inflate a total by a spurious ~24h), and a changeover spanning the break
  // gets that span netted out instead of double-counted as overrun.
  const shiftConfig = shiftsRes.recordset.find((s) => s.ShiftName === shift.shiftName);
  if (!shiftConfig) return null;

  const records = selectShiftWindowRecords(eventsRes.recordset, shiftsRes.recordset, shiftConfig, dateStr);
  if (!records.length) return null;
  const shiftStartMins = shiftConfig?.StartTime ? toMins(shiftConfig.StartTime) : null;
  const breakWindowMins = shiftConfig?.BreakStart && shiftConfig?.BreakEnd
    ? { start: toMins(shiftConfig.BreakStart), end: toMins(shiftConfig.BreakEnd) }
    : null;

  const rows = aggregateRecords(records, materials, dateStr, plans, shift.shiftName, realShiftNames, shiftStartMins, breakWindowMins);
  if (!rows.length) return null;

  const qualityByPartName = buildQualityByPartName(qLogRes.recordset);

  const enrichedRows = rows.map((r) => {
    const slowLoadingMins = r.slowLoadingMins || 0;
    const unloggedStopMins = r.unloggedStopMins || 0;
    const qLog = qualityByPartName[r.itemDescription];
    const rejected = qLog?.rejected ?? 0;
    const accepted  = Math.max(0, r.componentQty - rejected);
    const material = materials.find((m) => m.sapCode === r.sapCode);
    const totalDowntimeMins = Math.max(0, (r.lossMins || 0) - (r.coOverrunMins || 0));
    return {
      ...r,
      startedAt: r.startedAt || "",
      completedAt: r.completedAt || "",
      sheetSapCode: material?.sheetSapCode || "",
      sheetDescription: material?.sheetDescription || "",
      sheetWeightKg: Math.round((Number(material?.weight) || 0) * (r.actualQty || 0) * 100) / 100,
      scrapWeightKg: Math.round((Number(material?.scrapWeight) || 0) * (r.actualQty || 0) * 100) / 100,
      totalDowntimeMins,
      // Kept out of lossMins on purpose: lossMins feeds totalDowntimeMins
      // above and the HighDowntime alert threshold.
      slowLoadingMins,
      unloggedStopMins,
      // Actual Time + Downtime + Slow Loading + Minor Stops (same as the page)
      totalTimeMins: Math.round(((r.actualTimeMins || 0) + totalDowntimeMins + slowLoadingMins + unloggedStopMins) * 10) / 10,
      unloggedStopCount: r.unloggedStopCount || 0,
      unloggedStops: r.unloggedStops || [],
      accepted,
      rejected,
      // OEE with Q from the quality-log Accepted count (same as the page).
      ...oeeFromTimes({ ...r, componentQty: r.componentQty, accepted }),
    };
  });

  const totals = enrichedRows.reduce((acc, r) => {
    acc.planQty      += r.planQty;
    acc.actualQty     += r.actualQty;
    acc.componentQty += r.componentQty;
    acc.accepted      += r.accepted;
    acc.rejected      += r.rejected;
    acc.rejects       += r.rejects;
    acc.lossMins      += r.lossMins;
    acc.slowLoadingMins  += r.slowLoadingMins;
    acc.unloggedStopMins += r.unloggedStopMins;
    return acc;
  }, { planQty: 0, actualQty: 0, componentQty: 0, accepted: 0, rejected: 0, rejects: 0, lossMins: 0, slowLoadingMins: 0, unloggedStopMins: 0 });

  // Time-weighted shift OEE (same as the page's TOTAL row), not an average
  // of row percentages.
  Object.assign(totals, weightedOee(enrichedRows));
  totals.slowLoadingMins  = Math.round(totals.slowLoadingMins * 10) / 10;
  totals.unloggedStopMins = Math.round(totals.unloggedStopMins * 10) / 10;

  // ---- Shift-wide runtime/downtime/idle + changeover counts ----
  // Computed from the FULL shift record set, not the per-model row groups
  // aggregateRecords uses — a changeover is fundamentally a transition
  // between DIFFERENT models, so detecting it needs the full chronological
  // sequence, not a single-SAP-code subset (which never sees more than one
  // model and so can never register a transition).
  // Placeholder "strokes" and the scheduled break (Shift Break events and
  // Lunch/Dinner-tagged stops) are not work time — same rule as the rows.
  const workRecords = records.filter((r) => !isPlaceholderStroke(r) && r.state !== "Shift Break" &&
    (r.state === "Production" || realShiftNames.includes(r.shift)));
  const shiftEnriched = enrichRecords(workRecords);
  // Runtime = measured machine time of the rows (stroke timestamps), not a
  // raw sum of event durations.
  totals.runMins  = Math.round(enrichedRows.reduce((s, r) => s + (r.actualTimeMins || 0), 0));
  totals.totalTimeMins = Math.round(enrichedRows.reduce((s, r) => s + (r.totalTimeMins || 0), 0) * 10) / 10;
  // Merged (overlapping stops counted once) — the same figure the rows' Downtime column adds up to.
  totals.downMins = Math.round(mergedStateMins(shiftEnriched, "Downtime", shiftStartMins));
  totals.idleMins = Math.round(mergedStateMins(shiftEnriched, "Idle", shiftStartMins));

  // "Planned changeovers" = number of distinct models/parts planned for
  // this shift (i.e. every row that resolved to a real Planning Config
  // entry, produced or not — see planQtyFromConfig in aggregateRecords).
  // "Actual changeovers" = real model-to-model transitions detected across
  // the whole shift.
  totals.plannedChangeovers = enrichedRows.filter((r) => r.planQtyFromConfig).length;
  totals.actualChangeovers  = detectChangeovers(workRecords, undefined, shiftStartMins, breakWindowMins).length;

  // ---- Machine OEE card — the same time-weighted shift OEE as the table's
  // TOTAL row, so the email shows one OEE figure, not two different ones.
  totals.machineOEE          = totals.oee;
  totals.machineAvailability = totals.availability;
  totals.machinePerformance  = totals.performance;
  totals.machineQuality      = totals.quality;

  // Downtime reason breakdown — minutes lost per reason (excludes changeovers)
  const dtMap = {};
  dtLogRes.recordset.forEach((e) => {
    if (e.IsChangeover) return;
    const reason = e.ReasonName || "Unassigned";
    const mins = (() => {
      const [h, m, s] = String(e.Duration || "00:00:00").split(":").map(Number);
      return Math.round(((h || 0) * 3600 + (m || 0) * 60 + (s || 0)) / 60);
    })();
    dtMap[reason] = (dtMap[reason] || 0) + mins;
  });
  const downtimeBreakdown = Object.entries(dtMap)
    .map(([reason, mins]) => ({ reason, mins }))
    .sort((a, b) => b.mins - a.mins);

  return { shiftName: shift.shiftName, date: dateStr, rows: enrichedRows, totals, downtimeBreakdown };
};
