/**
 * productionLogic.js — backend port of Frontend/src/utils/productionLogic.js
 * Kept as a separate copy (rather than a cross-package import) since the
 * frontend file lives outside the backend's module resolution root. Logic
 * must stay in sync with the frontend version — same shift-end OEE figures
 * the Production Report shows should be reflected in the emailed report.
 */

export const IDLE_THRESHOLD_MINS = 10;  // Downtime ≥ 10 min → Idle
export const STD_CHANGEOVER_MINS = 5;   // Standard changeover allowance

export const parseDurSecs = (dur = "00:00:00") => {
  const [h, m, s] = (dur || "00:00:00").split(":").map(Number);
  return (h || 0) * 3600 + (m || 0) * 60 + (s || 0);
};

const toDecimalMins = (timeStr) => {
  if (!timeStr) return 0;
  const s = String(timeStr);
  const timePart = s.includes("T") ? s.split("T")[1]
                 : s.length > 10 && s.includes(" ") ? s.split(" ")[1]
                 : s;
  const p = timePart.split(":");
  return (parseInt(p[0], 10) || 0) * 60
       + (parseInt(p[1], 10) || 0)
       + (parseInt(p[2], 10) || 0) / 60;
};

const fmtMins = (m) =>
  `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(Math.floor(m % 60)).padStart(2, "0")}`;

export const classifyState = (record, idleThreshold = IDLE_THRESHOLD_MINS) => {
  if (record.state !== "Downtime") return record.state;
  const mins = parseDurSecs(record.duration) / 60;
  return mins >= idleThreshold ? "Idle" : "Downtime";
};

export const enrichRecords = (records, idleThreshold = IDLE_THRESHOLD_MINS) =>
  records.map((r) => ({ ...r, effectiveState: classifyState(r, idleThreshold) }));

// ── Interval merging (shared by changeover netting + downtime/idle totals) ────
// Merges a set of {start, end} intervals (any consistent unit — decimal
// minutes or epoch ms) into a non-overlapping union. Raw event logs for this
// line frequently nest a coarse gap-filler record around several
// finer-grained sub-records covering the same span, so summing each record's
// duration independently double/triple-counts the overlapping portions —
// merging first is required before any total-duration figure is trustworthy.
export const mergeIntervals = (intervals) => {
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const merged = [];
  for (const iv of sorted) {
    const last = merged[merged.length - 1];
    if (last && iv.start <= last.end) last.end = Math.max(last.end, iv.end);
    else merged.push({ ...iv });
  }
  return merged;
};

/**
 * Builds {start, end} decimal-minute intervals for `subset`, correctly
 * ordered across midnight — mirrors Frontend/src/utils/productionLogic.js's
 * buildIntervals (minus the eventDate-based day-indexing, since every
 * caller here is already scoped to a single EventDate/shift by SQL, so the
 * cross-day ambiguity that needed doesn't arise — only the intra-shift
 * midnight-crossing case does, same as detectChangeovers below).
 *
 * @param subset          The records to build intervals for.
 * @param thresholdSource  Records to detect the gap-guess threshold from when
 *                 falling back (mergedStateMins wants this to be the FULL
 *                 record set, not just its matching subset). Defaults to `subset`.
 * @param shiftStartMins  Minutes-since-midnight of the shift's start time —
 *                 pass this whenever it's known (see detectChangeovers) to
 *                 skip the fragile gap-guess auto-detection, which can
 *                 misfire on a plain day shift and inflate the total by a
 *                 spurious ~24h.
 */
const buildIntervals = (subset, thresholdSource, shiftStartMins) => {
  const withTimes = subset.filter((r) => r.startTime);
  if (!withTimes.length) return [];

  const rawTimes = (thresholdSource ?? withTimes)
    .filter((r) => r.startTime)
    .map((r) => toDecimalMins(r.startTime))
    .sort((a, b) => a - b);
  let autoThreshold = null;
  if (shiftStartMins !== null && shiftStartMins !== undefined) {
    autoThreshold = shiftStartMins;
  } else {
    let biggestGap = 0;
    let gapMid     = null;
    for (let i = 1; i < rawTimes.length; i++) {
      const gap = rawTimes[i] - rawTimes[i - 1];
      if (gap > biggestGap) { biggestGap = gap; gapMid = (rawTimes[i - 1] + rawTimes[i]) / 2; }
    }
    if (biggestGap > 360 && gapMid !== null && rawTimes[0] < 480) autoThreshold = gapMid;
  }
  const normalize = (m) => (autoThreshold !== null && m < autoThreshold) ? m + 1440 : m;

  return withTimes.map((r) => {
    const s = normalize(toDecimalMins(r.startTime));
    let e = normalize(toDecimalMins(r.endTime || r.startTime));
    if (e < s) e += 1440;
    return { start: s, end: e };
  });
};

/**
 * Total minutes covered by records whose (effectiveState || state) matches
 * `state`, after merging overlapping/duplicate records — so a coarse
 * downtime record and its nested finer sub-records aren't summed multiple
 * times over the same wall-clock span.
 *
 * @param records  Enriched records for ONE shift/date scope
 * @param state    "Idle" | "Downtime" | "Shift Break" | any effectiveState/state value
 * @param shiftStartMins  See buildIntervals — pass the shift's own start time
 *                 whenever known.
 */
export const mergedStateMins = (records, state, shiftStartMins = null) => {
  const matching = records.filter((r) => (r.effectiveState || r.state) === state && r.startTime);
  if (!matching.length) return 0;

  return mergeIntervals(buildIntervals(matching, records, shiftStartMins))
    .reduce((sum, iv) => sum + (iv.end - iv.start), 0);
};

/**
 * Same merge-then-sum as mergedStateMins, but for a record set the caller
 * has ALREADY filtered (e.g. computeOEE's downRecords, which mixes both
 * effectiveState "Idle" and "Downtime" rows under one raw state==="Downtime"
 * filter) — merges every record in the array with no further state check,
 * since splitting them into separate Idle/Downtime buckets and merging each
 * bucket separately would miss overlaps that span BOTH classifications (a
 * coarse multi-hour record classifies as Idle while a brief record nested
 * inside it classifies as Downtime, even though they cover the same span).
 *
 * @param shiftStartMins  See buildIntervals — pass the shift's own start time
 *                 whenever known.
 */
export const mergedDurationMins = (records, shiftStartMins = null) =>
  mergeIntervals(buildIntervals(records, records, shiftStartMins))
    .reduce((sum, iv) => sum + (iv.end - iv.start), 0);

/**
 * @param breakWindowMins  { start, end } minutes-since-midnight of the
 *                 shift's configured lunch/dinner break, so a changeover
 *                 that happens to span the break doesn't get that same span
 *                 counted twice. Pass null if unknown.
 */
export const detectChangeovers = (records, stdMins = STD_CHANGEOVER_MINS, shiftStartMins = null, breakWindowMins = null) => {
  // qty > 0 (not >= 0) — a 0-qty "Production" row is a rework/correction
  // sub-cycle on an already-produced part, not a new completed unit, so it
  // must not mark a changeover boundary (its start/end time doesn't
  // represent the real transition point between two models).
  const prod = records.filter((r) => r.state === "Production" && r.model && r.startTime && (r.qty ?? 0) > 0);
  if (!prod.length) return [];

  const rawTimes = prod.map((r) => toDecimalMins(r.startTime)).sort((a, b) => a - b);
  let autoThreshold = null;
  if (shiftStartMins !== null) {
    autoThreshold = shiftStartMins;
  } else {
    let biggestGap = 0;
    let gapMid     = null;
    for (let i = 1; i < rawTimes.length; i++) {
      const gap = rawTimes[i] - rawTimes[i - 1];
      if (gap > biggestGap) { biggestGap = gap; gapMid = (rawTimes[i - 1] + rawTimes[i]) / 2; }
    }
    if (biggestGap > 360 && gapMid !== null && rawTimes[0] < 480) {
      autoThreshold = gapMid;
    }
  }

  const normalize = (m) => (autoThreshold !== null && m < autoThreshold) ? m + 1440 : m;

  prod.sort((a, b) => normalize(toDecimalMins(a.startTime)) - normalize(toDecimalMins(b.startTime)));

  // ── Scheduled break intervals (Shift Break — lunch/dinner/shift-over) ──────
  // Wall-clock time already explained by a scheduled break must not ALSO be
  // counted as changeover time — otherwise a model switch that happens to
  // span a lunch/dinner break gets that same span counted TWICE: once as the
  // break, again as changeover overrun. Deliberately does NOT include generic
  // machine Downtime/Idle — a breakdown that occurs mid-changeover is real
  // changeover-blocking time (the new model genuinely wasn't set up and
  // running yet), so it stays counted as changeover, not netted out.
  // Raw break logs for this line frequently nest a coarse gap-filler record
  // around several finer-grained sub-records covering the same span, so the
  // intervals are merged into a non-overlapping union first (mergeIntervals,
  // exported above) — summing each record's overlap independently would
  // double/triple-count the overlapping portions.
  //
  // `records` with state === "Shift Break" essentially never occurs in
  // practice — FactoryOS's raw EventType is only ever "Production"/
  // "Downtime" — so this filter alone was silently a no-op. `breakWindowMins`
  // (the shift's own configured break, resolved by the caller) is the real
  // source of truth and is what actually nets a break out below.
  const stoppages = mergeIntervals([
    ...records
      .filter((r) => r.state === "Shift Break" && r.startTime)
      .map((r) => {
        const s = normalize(toDecimalMins(r.startTime));
        let e = normalize(toDecimalMins(r.endTime || r.startTime));
        if (e < s) e += 1440;
        return { start: s, end: e };
      }),
    ...(breakWindowMins ? [(() => {
      const s = normalize(breakWindowMins.start);
      let e = normalize(breakWindowMins.end);
      if (e < s) e += 1440;
      return { start: s, end: e };
    })()] : []),
  ]);
  const overlapMins = (aStart, aEnd, bStart, bEnd) =>
    Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));

  const changeovers = [];
  let prevModel   = null;
  let prevEndMins = null;
  let prevShift   = null;

  for (const r of prod) {
    const rawStart = toDecimalMins(r.startTime);
    const rawEnd   = toDecimalMins(r.endTime || r.startTime);
    const startMins = normalize(rawStart);
    const endMins   = normalize(rawEnd);

    if (prevModel !== null && prevModel !== r.model) {
      const rawGapMins = startMins - (prevEndMins ?? startMins);
      // A changeover can never take negative time. A negative rawGapMins
      // means prevEndMins is unreliable — e.g. the previous model's last
      // record had an anomalously long duration that overlapped several
      // OTHER models' real cycles in between — not that the changeover
      // ran backwards. Clamp to a zero-width marker at the new model's
      // actual start instead of stretching back to the bad timestamp.
      const gapMins = Math.max(0, rawGapMins);
      const coStartMins = rawGapMins < 0 ? startMins : (prevEndMins ?? startMins);

      // Net out any logged downtime/idle/break time inside this gap — the
      // remainder is the actual changeover (tooling/setup) time.
      const coveredMins = stoppages.reduce(
        (sum, s) => sum + overlapMins(coStartMins, startMins, s.start, s.end),
        0,
      );
      const netGapMins = Math.max(0, gapMins - coveredMins);
      const overrunMins = Math.max(0, netGapMins - stdMins);

      changeovers.push({
        fromModel:    prevModel,
        toModel:      r.model,
        shift:        r.shift || prevShift || null,
        startMins:    coStartMins,
        endMins:      startMins,
        durationMins: Math.round(netGapMins * 10) / 10,
        stdMins,
        overrunMins:  Math.round(overrunMins * 10) / 10,
        isOverrun:    netGapMins > stdMins,
        startTime:    fmtMins(coStartMins),
        endTime:      fmtMins(startMins),
      });
    }

    prevModel   = r.model;
    prevEndMins = endMins;
    prevShift   = r.shift || prevShift;
  }

  return changeovers;
};

export const isPunchingPart = (mat) =>
  mat && parseFloat(mat.noOfSheet) > 0 && parseFloat(mat.actualComponentsPerSheet) > 0;

export const componentQtyFromMachine = (machineQty, mat) => {
  const sheets = parseFloat(mat?.noOfSheet) || 1;
  const cps    = parseFloat(mat?.actualComponentsPerSheet) || 1;
  return machineQty * sheets * cps;
};

export const changeoverStats = (changeovers) => ({
  count:        changeovers.length,
  totalMins:    Math.round(changeovers.reduce((s, c) => s + c.durationMins, 0) * 10) / 10,
  overrunCount: changeovers.filter((c) => c.isOverrun).length,
  overrunMins:  Math.round(changeovers.reduce((s, c) => s + c.overrunMins, 0) * 10) / 10,
});

// ── Stroke-gap losses (slow loading + minor stops) ─────────────────────────
// Backend port of measureStrokeGaps in Frontend/src/utils/productionLogic.js —
// keep the two in sync.
export const SHORT_STOP_SECS = 60;          // same-part gap above this = a stop, not slow loading
export const PLACEHOLDER_STROKE_SECS = 600; // a "Production" event longer than this is a placeholder

/**
 * Time between consecutive strokes of the same part that the machine logged
 * as neither production nor downtime. Gaps touching any Downtime / Shift
 * Break record, or with another part's stroke in between, are skipped. The
 * part beyond the loading/unloading allowance is slow loading (gap <= 60 s)
 * or a minor stop (gap > 60 s).
 *
 * @param records  { state, model, _absMs, _absMsEnd } — epoch ms.
 * @param loadUnloadSecsFor  (stroke) => configured loading/unloading seconds.
 * @returns [{ stroke, gapSecs, overSecs, isStop, startMs, endMs }], attributed to the later stroke.
 */
export const measureStrokeGaps = (records, loadUnloadSecsFor = () => 0) =>
  measureStrokeTime(records, loadUnloadSecsFor).gaps.filter((g) => g.overSecs > 0);

/** True for a "Production" event too long to be one stroke (sync placeholder). */
export const isPlaceholderStroke = (r) =>
  r.state === "Production" && r._absMs != null && r._absMsEnd != null &&
  (r._absMsEnd - r._absMs) / 1000 > PLACEHOLDER_STROKE_SECS;

/**
 * Measured machine time from the stroke timestamps (backend port of the
 * same function in Frontend/src/utils/productionLogic.js — keep in sync).
 * @returns { strokes: [{ stroke, runSecs }], gaps: [{ stroke, gapSecs, withinSecs, overSecs, isStop, startMs, endMs }] }
 */
export const measureStrokeTime = (records, loadUnloadSecsFor = () => 0) => {
  const seen = new Set();
  const strokes = records
    .filter((r) => r.state === "Production" && r._absMs != null && r._absMsEnd != null)
    .filter((r) => r._absMsEnd >= r._absMs && !isPlaceholderStroke(r))
    .filter((r) => {
      const key = `${r._absMs}|${r.model}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a._absMs - b._absMs);

  const stops = records
    .filter((r) => r.state !== "Production" && r._absMs != null)
    .map((r) => [r._absMs, Math.max(r._absMs, r._absMsEnd ?? r._absMs)]);
  const touchesStop = (a, b) => stops.some(([s, e]) => s < b && e > a);

  const runs = [];
  const gaps = [];
  // Measure from the latest stroke end so far — near-duplicate strokes overlap.
  let lastEndMs = -Infinity;
  for (let i = 0; i < strokes.length; i++) {
    const cur = strokes[i];
    const prev = strokes[i - 1];
    const startMs = lastEndMs;
    runs.push({ stroke: cur, runSecs: Math.max(0, cur._absMsEnd - Math.max(cur._absMs, lastEndMs)) / 1000 });
    lastEndMs = Math.max(lastEndMs, cur._absMsEnd);
    if (!prev || prev.model !== cur.model) continue; // first stroke / part change — not loading
    const endMs = cur._absMs;
    if (endMs <= startMs || touchesStop(startMs, endMs)) continue;
    const gapSecs = (endMs - startMs) / 1000;
    const withinSecs = Math.min(gapSecs, Number(loadUnloadSecsFor(cur)) || 0);
    const overSecs = gapSecs - withinSecs;
    gaps.push({ stroke: cur, gapSecs, withinSecs, overSecs, isStop: gapSecs > SHORT_STOP_SECS && overSecs > 0, startMs, endMs });
  }
  return { strokes: runs, gaps };
};

// Epoch ms built as UTC-midnight + time of day (see shift-report.service.js) -> "HH:MM:SS"
export const fmtClockUtc = (ms) => {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
};

/**
 * Extract the actual program name from a machine barcode string.
 * "% O0001(1130596-C-OUTER-BTM-FLT-875H-NEW)" → "1130596-C-OUTER-BTM-FLT-875H-NEW"
 */
export const extractProgramName = (barcode) => {
  if (!barcode) return null;
  const m = String(barcode).match(/O\d+\(([^)]+)\)/);
  return m ? m[1].trim() : String(barcode).trim();
};

export const extractSapCode = (modelString) => {
  if (!modelString) return null;
  const match = String(modelString).match(/\d+/);
  return match ? match[0] : null;
};

/**
 * Material lookup — tries ALL numeric sequences in the program name,
 * longest first (most likely to be the SAP code). Mirrors the frontend's
 * getMaterialByModel in masterConfigSlice.js exactly.
 */
export const getMaterialByModel = (materials, modelString) => {
  if (!modelString || !materials?.length) return null;

  const allNums = [...String(modelString).matchAll(/\d+/g)]
    .map((m) => m[0])
    .sort((a, b) => b.length - a.length);

  if (!allNums.length) return null;

  for (const num of allNums) {
    const exact = materials.find((m) => m.sapCode === num);
    if (exact) return exact;

    const stripped = num.replace(/^0+/, "");
    if (stripped && stripped !== num) {
      const noZero = materials.find((m) => m.sapCode === stripped);
      if (noZero) return noZero;
    }

    const search = stripped || num;
    if (search.length >= 4) {
      const inName = materials.find((m) => m.partName && m.partName.includes(search));
      if (inName) return inName;
    }
  }

  return null;
};

/** Maps a PartProcessEvents DB row to the internal record shape used by aggregateRecords. */
export const mapDbRecord = (r) => {
  const rawBarcode  = r.Barcode || null;
  const programName = extractProgramName(rawBarcode);
  const sapCode     = extractSapCode(programName);

  return {
    eventId:        r.EventId,
    shift:          r.ShiftName || "—",
    state:          r.EventType || "Production",
    model:          programName,
    sapCode,
    startTime:      r.StartTime || "",
    endTime:        r.EndTime || "",
    duration:       r.Duration || "00:00:00",
    qty:            r.PartsQty ?? 0,
    quality:        r.PartsQuality || null,
  };
};

const MACHINE_POWER_KW = 5;

/**
 * Machine-wide OEE for a shift — backend port of usePartProcessOEE.js's
 * computeOEE(). Unlike aggregateRecords' per-SAP-code rows (each with its
 * own OEE%), this collapses the WHOLE shift into a single Availability/
 * Performance/Quality/OEE figure the way OEE is actually meant to be read
 * for a machine — averaging the per-row OEE percentages (which is what the
 * "Average OEE" metric card used to show) isn't equivalent to this and can
 * be pulled around by small-volume parts with an outsized share of rows.
 *
 * @param prodRecords  Production-state records for the shift (mapDbRecord shape)
 * @param downRecords  Downtime-state records for the shift
 * @param plannedMins  The shift's configured duration in minutes
 * @param materials    MaterialConfigs rows
 */
export const computeOEE = ({ prodRecords, downRecords, plannedMins, materials, shiftStartMins = null }) => {
  const ZERO = { A: 0, P: 100, Q: 100, OEE: 0, runTimeMins: 0, downMins: 0 };
  if (!prodRecords.length && !downRecords.length) return ZERO;

  const qty      = prodRecords.reduce((s, r) => s + (r.qty ?? 0), 0);
  // Merge overlapping/duplicate downtime records before summing — raw sync
  // data nests a coarse gap-filler record around several finer-grained
  // sub-records covering the same span, so naive per-record summation
  // double/triple-counts that overlap.
  const downMins = Math.round(mergedDurationMins(downRecords, shiftStartMins));
  const downSecs = downMins * 60;
  const runSecs  = prodRecords.reduce((s, r) => s + parseDurSecs(r.duration), 0);
  const runTimeMins = Math.round(runSecs / 60);

  // A: Availability — planned shift duration less downtime. Computed before
  // the qty===0 short-circuit below: Availability only needs runtime/
  // downtime (both already known here), so a window with zero COMPLETED
  // parts (still mid-cycle, or a downtime-only window) can still have a
  // real, non-zero A instead of being hardcoded to 0.
  const planned = Math.max(plannedMins, runTimeMins, 1);
  const A = Math.min(100, Math.max(0, Math.round(((planned - downMins) / planned) * 100)));

  if (qty === 0) return { ...ZERO, downMins, runTimeMins, A, OEE: A };

  // Component-unit quantities, tallied per model actually run so P below can
  // weight each model by its OWN configured cycle time.
  const hasQualityData = prodRecords.some((r) => r.quality != null && r.quality !== "");
  const modelComponentTally = {};
  prodRecords.forEach((r) => {
    const mat = getMaterialByModel(materials, r.model);
    const comp = componentQtyFromMachine(r.qty ?? 0, mat);
    if (r.model) modelComponentTally[r.model] = (modelComponentTally[r.model] || 0) + comp;
  });

  // P: Performance — ideal production time (sum, across every model run, of
  // that model's own component qty × its own DefinedComponentCycleTime) over
  // net operating time. Models with no configured cycle time simply don't
  // contribute to either side instead of penalising the whole shift.
  let idealProdSecs = 0;
  let anyIdealCycle = false;
  Object.entries(modelComponentTally).forEach(([model, compQty]) => {
    const mat = getMaterialByModel(materials, model);
    const cycleSecs = mat?.definedComponentCycleTime > 0 ? mat.definedComponentCycleTime : null;
    if (cycleSecs) {
      idealProdSecs += compQty * cycleSecs;
      anyIdealCycle = true;
    }
  });
  const netSecs = Math.max(1, planned * 60 - downSecs);
  const P = anyIdealCycle ? Math.min(100, Math.max(0, Math.round((idealProdSecs / netSecs) * 100))) : 100;

  // Q: Quality — good qty / total qty across the whole shift.
  const good = hasQualityData
    ? prodRecords.filter((r) => r.quality === "GOOD").reduce((s, r) => s + (r.qty ?? 0), 0)
    : qty;
  const Q = qty > 0 ? Math.min(100, Math.round((good / qty) * 100)) : 100;

  const OEE = Math.round((A * P * Q) / 10000);

  return { A, P, Q, OEE, runTimeMins, downMins };
};

/**
 * Aggregate raw PartProcessEvents (already mapped via mapDbRecord) into
 * per-model OEE/production rows — backend port of ProductionReport.jsx's
 * aggregateRecords(), used to build the shift-end email report.
 */
/**
 * A / P / Q / OEE from measured time — same formulas as the Production
 * Report page (ProductionReport.jsx). Works for one row or for summed rows
 * (time-weighted shift totals):
 *   A = operating / (operating + downtime)
 *   P = ideal / operating   (Standard-CT rows only; none → null)
 *   Q = accepted / components
 * Returns percentages (1 decimal), null when not computable.
 */
export const oeeFromTimes = ({ operatingSecs = 0, downtimeTotalSecs = 0, idealSecs = 0, perfOperatingSecs = 0, componentQty = 0, accepted = 0 }) => {
  if (!(componentQty > 0)) return { availability: null, performance: null, quality: null, oee: null };
  const A = operatingSecs + downtimeTotalSecs > 0 ? operatingSecs / (operatingSecs + downtimeTotalSecs) : null;
  const P = perfOperatingSecs > 0 ? Math.min(1, idealSecs / perfOperatingSecs) : null;
  const Q = Math.min(1, accepted / componentQty);
  const pct = (x) => (x == null ? null : Math.round(x * 1000) / 10);
  return {
    availability: pct(A),
    performance: pct(P),
    quality: pct(Q),
    oee: A != null && P != null ? pct(A * P * Q) : null,
  };
};

/** Time-weighted A/P/Q/OEE over rows carrying oeeFromTimes inputs. */
export const weightedOee = (rows) => {
  const s = (k) => rows.reduce((acc, r) => acc + (Number(r[k]) || 0), 0);
  return oeeFromTimes({
    operatingSecs: s("operatingSecs"), downtimeTotalSecs: s("downtimeTotalSecs"),
    idealSecs: s("idealSecs"), perfOperatingSecs: s("perfOperatingSecs"),
    componentQty: s("componentQty"), accepted: s("accepted"),
  });
};

export const aggregateRecords = (records, materials, dateStr, plans = [], shiftName = null, realShiftNames = [], shiftStartMins = null, breakWindowMins = null) => {
  if (!records.length) return [];

  // Same rules as the Production Report page (ProductionReport.jsx's
  // aggregateRecords) — keep in sync:
  //  * placeholder "Production" events (one event spanning many minutes or
  //    hours) are dropped — not strokes;
  //  * Lunch/Dinner-tagged strokes belong to the real shift around them, and
  //    Lunch/Dinner downtime / Shift Break events are the scheduled break —
  //    kept only as context for gap measurement, never counted as downtime;
  //  * a stop goes to the part that ran before it in the same shift, or —
  //    before the shift's first part — to the part that ran next.
  const sorted = enrichRecords(records)
    .filter((r) => !isPlaceholderStroke(r))
    .sort((a, b) => (a._absMs ?? 0) - (b._absMs ?? 0));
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
    const mat     = getMaterialByModel(materials, r.model);
    const sapCode = mat?.sapCode || r.sapCode || "UNKNOWN";
    const key = sapCode;

    if (!map[key]) {
      map[key] = {
        sapCode, model: r.model,
        itemDescription: mat?.partName || r.model || "-",
        definedCycleTime: mat?.definedComponentCycleTime || 0,
        stdChangeoverTime: STD_CHANGEOVER_MINS,
        date: dateStr,
        startedAt: "", completedAt: "",
        planQty: 0, actualQty: 0, goodQty: 0,
        downtimeCount: 0,
        idleCount: 0,
        cycleSecs: [], productionEvents: 0,
        rawRecords: [],
        completedAtMs: null,
        runSecs: 0, slowLoadingSecs: 0, unloggedStopSecs: 0, unloggedStops: [],
      };
    }

    const g = map[key];
    g.rawRecords.push(r);
    // Records are sorted by absolute time above, so the first record is the
    // start; Completed is the latest END seen (not just the last record's).
    if (!g.startedAt && r.startTime) { g.startedAt = r.startTime; g.startedAtMs = r._absMs ?? null; }
    const endMs = r._absMsEnd ?? r._absMs;
    if (endMs != null ? (g.completedAtMs == null || endMs > g.completedAtMs) : (r.endTime || r.startTime)) {
      g.completedAtMs = endMs ?? g.completedAtMs;
      g.completedAt = r.endTime || r.startTime;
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

  // ---- Measured time from stroke timestamps (needs _absMs/_absMsEnd) ----
  // Actual Time = machine cycles + loading within the allowance; the gap
  // beyond it is slow loading (<= 1 min) or a minor stop (> 1 min).
  // Measured on `normalized` so gaps spanning a break or downtime are skipped.
  const keyOf = (r) => getMaterialByModel(materials, r.model)?.sapCode || r.sapCode || "UNKNOWN";
  const measured = measureStrokeTime(
    normalized,
    (stroke) => getMaterialByModel(materials, stroke.model)?.pncLoadingUnloading,
  );
  measured.strokes.forEach(({ stroke, runSecs }) => {
    const g = map[keyOf(stroke)];
    if (g) g.runSecs += runSecs;
  });
  measured.gaps.forEach((gap) => {
    const g = map[keyOf(gap.stroke)];
    if (!g) return;
    g.runSecs += gap.withinSecs;
    if (gap.isStop) {
      g.unloggedStopSecs += gap.overSecs;
      g.unloggedStops.push({ from: fmtClockUtc(gap.startMs), to: fmtClockUtc(gap.endMs), mins: Math.round(gap.gapSecs / 6) / 10 });
    } else {
      g.slowLoadingSecs += gap.overSecs;
    }
  });

  // ---- Resolve planned qty per SAP code, consuming at most one plan each ----
  // buildShiftReport already scopes `records`/this whole call to a single
  // shift+date, so a plain SAP-code match here is equivalent to the
  // date+shift+SAP match the frontend needs (Frontend/src/pages/PartProcess/
  // ProductionReport.jsx's aggregateRecords) — no separate shift dimension
  // needed in the grouping key. Plans aren't reliably tagged to a real shift
  // (legacy rows use stale values that match nothing), so an exact shift
  // match is tried first, falling back to "All Shifts"/unrecognized values.
  // Each plan is consumed by at most one row; a leftover, unmatched plan
  // becomes its own "planned but not yet produced" row below.
  const availablePlans = plans
    .filter((p) => p.status !== false && p.status !== 0)
    .map((p) => ({ ...p, _used: false }));

  const consumePlan = (sapCode) => {
    let p = availablePlans.find((c) => !c._used && c.sapCode === sapCode && c.shift === shiftName);
    if (!p) {
      p = availablePlans.find((c) => !c._used && c.sapCode === sapCode &&
        (c.shift === "All Shifts" || !realShiftNames.includes(c.shift)));
    }
    if (p) p._used = true;
    return p;
  };

  // Production order — the part made first is listed first (SAP-code keys
  // would otherwise iterate in numeric order, not insertion order).
  const producedRows = Object.values(map)
    .filter((row) => row.sapCode !== "UNKNOWN")
    .sort((a, b) => (a.startedAtMs ?? Infinity) - (b.startedAtMs ?? Infinity))
    .map((row, idx) => {
      const avgCycleSecs = row.cycleSecs.length > 0
        ? Math.round(row.cycleSecs.reduce((a, b) => a + b, 0) / row.cycleSecs.length)
        : row.definedCycleTime;

      const cos      = detectChangeovers(row.rawRecords, undefined, shiftStartMins, breakWindowMins);
      const coSt     = changeoverStats(cos);
      // Merge overlapping/duplicate Downtime & Idle records before summing —
      // raw sync data nests a coarse gap-filler record around several
      // finer-grained sub-records covering the same span, so naive
      // per-record summation double/triple-counts that overlap.
      const downtimeSecs = mergedStateMins(row.rawRecords, "Downtime", shiftStartMins) * 60;
      const idleSecs     = mergedStateMins(row.rawRecords, "Idle", shiftStartMins) * 60;
      const downMins = Math.round(downtimeSecs / 60);
      const idleMins = Math.round(idleSecs / 60);
      const lossMins = downMins + idleMins + coSt.overrunMins;
      // Plan Qty comes from the real Planning Configuration entry when one
      // matches; otherwise falls back to a +5% estimate over actual qty.
      const matchedPlan = consumePlan(row.sapCode);
      const plannedQty  = matchedPlan ? Number(matchedPlan.targetQty) || 0 : 0;
      const planQty     = plannedQty > 0 ? plannedQty : Math.ceil(row.actualQty * 1.05);
      const reqTimeMins = Math.round((planQty * row.definedCycleTime) / 60);

      const availableTimeSecs = planQty * row.definedCycleTime;
      const totalDowntimeSecs = downtimeSecs + idleSecs;
      // Measured from the stroke timestamps (see above), not qty x avg cycle.
      const actualTimeMins = Math.round(row.runSecs / 6) / 10;
      void availableTimeSecs; // Required Time only — no longer part of OEE

      const rejects = row.actualQty - row.goodQty;

      const idealEnergyWh  = Math.round((planQty * row.definedCycleTime * MACHINE_POWER_KW) / 3600);
      const actualEnergyWh = Math.round((row.actualQty * avgCycleSecs * MACHINE_POWER_KW) / 3600);

      const matForRow = getMaterialByModel(materials, row.model);
      const punching     = isPunchingPart(matForRow);
      const noOfSheet     = Number(matForRow?.noOfSheet) || 0;
      const compPerSheet  = Number(matForRow?.actualComponentsPerSheet) || 0;
      const loadUnload    = Number(matForRow?.pncLoadingUnloading) || 0;

      const sheetCT = punching && noOfSheet > 0
        ? Math.round((avgCycleSecs / noOfSheet) * 100) / 100
        : avgCycleSecs;
      // Actual CT = (machine cycle time + load/unload allowance) spread across
      // every component produced per machine cycle (comps/sheet × sheets/cycle).
      const compCT = punching && compPerSheet > 0 && noOfSheet > 0
        ? Math.round(((avgCycleSecs + loadUnload) / (compPerSheet * noOfSheet)) * 100) / 100
        : null;
      const compQty = punching && noOfSheet > 0 && compPerSheet > 0
        ? Math.round(noOfSheet * compPerSheet * row.actualQty)
        : row.actualQty;

      // OEE from measured time — same as the Production Report page (see oeeFromTimes).
      const operatingSecs = row.runSecs + row.slowLoadingSecs + row.unloggedStopSecs;
      const hasStdCT = row.definedCycleTime > 0;
      const oeeTimes = {
        operatingSecs,
        downtimeTotalSecs: totalDowntimeSecs,
        // Capped at this row's operating time so a wrong (too slow) Standard
        // CT can't inflate the shift's weighted P.
        idealSecs: hasStdCT ? Math.min(compQty * row.definedCycleTime, operatingSecs) : 0,
        perfOperatingSecs: hasStdCT ? operatingSecs : 0,
      };
      // Q from the machine GOOD flag here; shift-report.service.js re-runs
      // oeeFromTimes with the quality-log Accepted count.
      const goodComp = row.actualQty > 0 ? Math.round((row.goodQty / row.actualQty) * compQty) : 0;
      const { availability, performance, quality, oee } =
        oeeFromTimes({ ...oeeTimes, componentQty: compQty, accepted: goodComp });

      return {
        srNo: idx + 1,
        date: row.date,
        startedAt: row.startedAt,
        completedAt: row.completedAt,
        sapCode: row.sapCode,
        itemDescription: row.itemDescription,
        planQty,
        actualQty: row.actualQty,
        isPunching: punching,
        componentQty: compQty,
        componentCycleTime: compCT,
        reqTimeMins,
        actualTimeMins,
        definedCycleTime: row.definedCycleTime,
        sheetCycleTime: sheetCT,
        stdChangeoverTime:    row.stdChangeoverTime,
        actualChangeoverTime: Math.round(coSt.totalMins * 10) / 10,
        plannedChangeovers:   coSt.count,
        actualChangeovers:    coSt.count,
        coOverrunMins:        coSt.overrunMins,
        coOverrunCount:       coSt.overrunCount,
        idleMins,
        slowLoadingMins: Math.round(row.slowLoadingSecs / 6) / 10,
        unloggedStopMins: Math.round(row.unloggedStopSecs / 6) / 10,
        unloggedStopCount: row.unloggedStops.length,
        unloggedStops: row.unloggedStops,
        rejects,
        lossMins,
        oee,
        availability,
        performance,
        quality,
        ...oeeTimes,
        idealEnergyWh,
        actualEnergyWh,
        planQtyFromConfig: plannedQty > 0,
        isGhost: false,
      };
    });

  // ---- Plans with no matching actual production become their own rows —
  // "planned, not yet produced" — so the shift-end report shows what was
  // due this shift but never started, instead of silently omitting it.
  const ghostRows = availablePlans
    .filter((p) => !p._used)
    .map((p, i) => ({
      srNo: producedRows.length + i + 1,
      date: dateStr,
      startedAt: "Not Stated", completedAt: "",
      sapCode: p.sapCode,
      itemDescription: p.partName || p.sapCode,
      planQty: Number(p.targetQty) || 0,
      actualQty: 0, isPunching: false, componentQty: 0, componentCycleTime: null,
      reqTimeMins: 0, actualTimeMins: 0, definedCycleTime: 0, sheetCycleTime: 0,
      stdChangeoverTime: STD_CHANGEOVER_MINS, actualChangeoverTime: 0,
      plannedChangeovers: 0, actualChangeovers: 0, coOverrunMins: 0, coOverrunCount: 0,
      idleMins: 0, rejects: 0, lossMins: 0,
      oee: null, availability: null, performance: null, quality: null,
      operatingSecs: 0, downtimeTotalSecs: 0, idealSecs: 0, perfOperatingSecs: 0,
      idealEnergyWh: 0, actualEnergyWh: 0,
      planQtyFromConfig: true,
      isGhost: true,
    }));

  return [...producedRows, ...ghostRows];
};
