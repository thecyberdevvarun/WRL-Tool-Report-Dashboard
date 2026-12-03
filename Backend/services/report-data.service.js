/**
 * Per-report-type data aggregation for the shift-end email Excel attachments.
 * Each builder returns the same `blocks` shape the frontend's multi-section
 * exports use (Frontend/src/utils/reportExport.js) — a flat ordered list of
 * table sections — but reads from one shared raw-data fetch instead of the
 * live API calls the report pages make, since this runs server-side off the
 * shift-end cron. Only table blocks are produced; a spreadsheet attachment
 * is for the raw sortable numbers, not static chart images.
 */
import {
  enrichRecords, detectChangeovers, changeoverStats, parseDurSecs,
  getMaterialByModel, isPlaceholderStroke, mergedStateMins, mergedDurationMins,
} from "../utils/production-logic.js";
import { selectShiftWindowRecords } from "./shift-report.service.js";

const MATERIAL_SELECT = `
  SELECT
    Id AS id, SapCode AS sapCode, PartName AS partName,
    NoOfSheet AS noOfSheet, ActualComponentsPerSheet AS actualComponentsPerSheet,
    PncLoadingUnloading AS pncLoadingUnloading, DefinedComponentCycleTime AS definedComponentCycleTime,
    Status AS status
  FROM MaterialConfigs WHERE Status = 1`;

// "HH:MM" -> minutes since midnight
const toMins = (hhmm) => {
  const [h, m] = String(hhmm || "0:0").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

// ── Shared raw fetch — events, materials, downtime log for one shift occurrence ──
export const fetchShiftRawData = async (pool, shift, dateStr) => {
  const [eventsRes, materialsRes, dtLogRes, shiftsRes] = await Promise.all([
    // This day + the next, every ShiftName — narrowed to the shift's time
    // window below (same rule as the Production Report attachment and the
    // report pages).
    pool.request().input("date", dateStr).query(`
      SELECT EventId, EventDate, ShiftName, EventType, Barcode, StartTime, EndTime, Duration, PartsQty, PartsQuality
      FROM PartProcessEvents
      WHERE EventDate BETWEEN @date AND DATEADD(day, 1, CAST(@date AS date)) AND Status = 1`),
    pool.request().query(MATERIAL_SELECT),
    pool.request().input("date", dateStr).input("shiftName", shift.shiftName).query(`
      SELECT Id, SrNo, EventId, ShiftName, EventDate, StartTime, EndTime, Duration, Model, FromModel,
             IsChangeover, ReasonCode, ReasonName, Category, Planned, Remarks, LoggedAt
      FROM PartProcessDowntimeLog WHERE EventDate = @date AND ShiftName = @shiftName ORDER BY LoggedAt DESC`),
    pool.request().query(`
      SELECT ShiftName, StartTime, EndTime, BreakStart, BreakEnd
      FROM ShiftConfigs WHERE Status = 1`),
  ]);

  // Resolves the shift's actual start time and configured lunch/dinner
  // break, so detectChangeovers below gets a known boundary instead of
  // guessing (which can misfire and inflate a total by a spurious ~24h),
  // and a changeover spanning the break gets that span netted out instead
  // of double-counted as overrun.
  const shiftConfig = shiftsRes.recordset.find((s) => s.ShiftName === shift.shiftName) || null;
  const realShiftNames = shiftsRes.recordset.map((s) => s.ShiftName);
  const shiftStartMins = shiftConfig?.StartTime ? toMins(shiftConfig.StartTime) : null;
  const breakWindowMins = shiftConfig?.BreakStart && shiftConfig?.BreakEnd
    ? { start: toMins(shiftConfig.BreakStart), end: toMins(shiftConfig.BreakEnd) }
    : null;

  return {
    // Shift window (clipped at the edges), placeholder "strokes" dropped.
    records: shiftConfig
      ? selectShiftWindowRecords(eventsRes.recordset, shiftsRes.recordset, shiftConfig, dateStr)
        .filter((r) => !isPlaceholderStroke(r))
      : [],
    realShiftNames,
    materials: materialsRes.recordset,
    dtLogRows: dtLogRes.recordset,
    dateStr,
    shiftName: shift.shiftName,
    shiftStartMins,
    breakWindowMins,
  };
};

// ── Downtime Report ───────────────────────────────────────────────────────
export const buildDowntimeReportBlocks = (raw) => {
  const { materials, dtLogRows } = raw;
  const enriched = enrichRecords(raw.records);
  // Excludes scheduled lunch/dinner-break machine-idle time — same fix as
  // the frontend Downtime Report/Dashboard: FactoryOS logs that time as a
  // plain EventType="Downtime" row (ShiftName "Lunch"/"Dinner" is the only
  // signal it's a scheduled break, not a fault), so without this it would
  // inflate the emailed report's totals and show as "Unassigned".
  const realShiftNames = raw.realShiftNames || [];
  const isBreak = (r) => r.shift === "Lunch" || r.shift === "Dinner" ||
    (realShiftNames.length > 0 && !!r.shift && r.shift !== "—" && !realShiftNames.includes(r.shift));
  const allDT = enriched.filter((r) => r.state === "Downtime" && !isBreak(r));

  const dtRows = allDT.map((r, idx) => {
    const logged = dtLogRows.find((d) => d.EventId && String(d.EventId) === String(r.eventId));
    return {
      idx: idx + 1, shift: r.shift,
      type: r.effectiveState === "Idle" ? "Idle" : "Downtime",
      start: r.startTime, end: r.endTime, duration: r.duration,
      reason: logged?.ReasonName || "Unassigned",
    };
  });

  const changeovers = detectChangeovers(
    raw.records.filter((r) => r.state !== "Shift Break" && !(r.state !== "Production" && isBreak(r))),
    undefined, raw.shiftStartMins, raw.breakWindowMins,
  );
  const coRows = changeovers.map((c, i) => ({
    idx: i + 1, shift: c.shift || "—",
    fromModel: getMaterialByModel(materials, c.fromModel)?.partName || c.fromModel,
    toModel: getMaterialByModel(materials, c.toModel)?.partName || c.toModel,
    start: c.startTime, end: c.endTime, duration: `${c.durationMins.toFixed(1)}m`,
    status: c.isOverrun ? `+${c.overrunMins.toFixed(1)}m overrun` : "Within std",
  }));

  const blocks = [{
    type: "table", heading: "Downtime Events",
    columns: [
      { label: "#", align: "center", value: (r) => r.idx },
      { label: "Shift", align: "left", value: (r) => r.shift },
      { label: "Type", align: "center", value: (r) => r.type },
      { label: "Start", align: "left", value: (r) => r.start },
      { label: "End", align: "left", value: (r) => r.end },
      { label: "Duration", align: "center", value: (r) => r.duration },
      { label: "Reason", align: "left", value: (r) => r.reason, width: 2.5 },
    ],
    rows: dtRows,
  }];

  if (coRows.length) {
    blocks.push({
      type: "table", heading: "Changeovers",
      columns: [
        { label: "#", align: "center", value: (r) => r.idx },
        { label: "Shift", align: "left", value: (r) => r.shift },
        { label: "From", align: "left", value: (r) => r.fromModel, width: 2 },
        { label: "To", align: "left", value: (r) => r.toModel, width: 2 },
        { label: "Start", align: "left", value: (r) => r.start },
        { label: "End", align: "left", value: (r) => r.end },
        { label: "Duration", align: "center", value: (r) => r.duration },
        { label: "Status", align: "left", value: (r) => r.status, width: 2 },
      ],
      rows: coRows,
    });
  }

  // Merged (overlapping/nested stops counted once) — the same minutes the
  // Downtime Report page and the Production Report show.
  const briefSecs = mergedStateMins(allDT, "Downtime", raw.shiftStartMins) * 60;
  const idleSecs = mergedStateMins(allDT, "Idle", raw.shiftStartMins) * 60;
  const coStats = changeoverStats(changeovers);

  if (briefSecs + idleSecs + coStats.overrunMins > 0) {
    blocks.push({
      type: "table", heading: "Loss Summary",
      columns: [
        { label: "Type", align: "left", value: (r) => r.type, width: 2 },
        { label: "Minutes", align: "center", value: (r) => r.mins },
      ],
      rows: [
        { type: "Downtime (< 10 min stops)", mins: Math.round(briefSecs / 60) },
        { type: "Idle (>= 10 min stops)", mins: Math.round(idleSecs / 60) },
        // Overlapping stops counted once — matches the Production Report's Downtime total.
        { type: "Total Downtime", mins: Math.round(mergedDurationMins(allDT, raw.shiftStartMins)) },
        { type: "Changeover Overrun", mins: coStats.overrunMins },
      ],
    });
  }

  // Loss by Reason / Department — straight from the logged downtime entries
  // (their own Duration field), same source the Downtime Report page charts.
  const reasonMins = {};
  const deptMins = {};
  dtLogRows.forEach((e) => {
    if (e.IsChangeover) return;
    const mins = Math.round(parseDurSecs(e.Duration) / 60);
    const reason = e.ReasonName || "Unassigned";
    reasonMins[reason] = (reasonMins[reason] || 0) + mins;
    if (e.Category) deptMins[e.Category] = (deptMins[e.Category] || 0) + mins;
  });
  const reasonEntries = Object.entries(reasonMins).sort((a, b) => b[1] - a[1]);
  const deptEntries = Object.entries(deptMins).sort((a, b) => b[1] - a[1]);

  if (reasonEntries.length) {
    blocks.push({
      type: "table", heading: "Loss by Reason",
      columns: [
        { label: "Reason", align: "left", value: (r) => r[0], width: 3 },
        { label: "Minutes", align: "center", value: (r) => r[1] },
      ],
      rows: reasonEntries,
    });
  }

  if (deptEntries.length) {
    blocks.push({
      type: "table", heading: "Loss by Department",
      columns: [
        { label: "Department", align: "left", value: (r) => r[0], width: 2.5 },
        { label: "Minutes", align: "center", value: (r) => r[1] },
      ],
      rows: deptEntries,
    });
  }

  if (dtLogRows.length) {
    blocks.push({
      type: "table", heading: "Logged Entries",
      columns: [
        { label: "Shift", align: "left", value: (e) => e.ShiftName || "" },
        { label: "Type", align: "center", value: (e) => (e.IsChangeover ? "Changeover" : "Downtime") },
        { label: "Start", align: "left", value: (e) => e.StartTime || "" },
        { label: "End", align: "left", value: (e) => e.EndTime || "" },
        { label: "Duration", align: "center", value: (e) => e.Duration || "" },
        { label: "Reason", align: "left", value: (e) => e.ReasonName || "", width: 1.5 },
        { label: "Category", align: "left", value: (e) => e.Category || "" },
        { label: "Remarks", align: "left", value: (e) => e.Remarks || "", width: 1.5 },
      ],
      rows: dtLogRows,
    });
  }

  return blocks;
};
