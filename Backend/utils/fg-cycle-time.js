// FG cycle time — how long units take to reach FG label print on final
// assembly. Pure roll-ups (no DB); the SQL in fg-cycle-time.controller.js
// hands over pre-aggregated sums so a month of units never leaves the DB.
//
// Two measures per unit, both ending at FG label print (Complete stamp):
//   assembly: first stamp at the component-scan station (start of final assembly)
//   total:    the unit's very first stamp (foaming / post-foaming QA)

export const FG_STATIONS = { 1220010: "FZ / CHOC Line", 1230017: "SUS Line" }; // VISI units (FZ / CHOC FG station) are reported as "VISI Line"
// First final-assembly station on each line (component scan).
export const COMP_SCAN_STATIONS = [1220005, 1230013];

const dayKey = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

// Combine pre-aggregated rows: { aN, aSum, aMin, aMax, tN, tSum, tMin, tMax } (seconds).
const emptyAgg = () => ({ units: 0, aN: 0, aSum: 0, aMin: null, aMax: null, aLong: 0, tN: 0, tSum: 0, tMin: null, tMax: null, tLong: 0 });
const add = (acc, r) => {
  acc.units += r.units || 0;
  for (const p of ["a", "t"]) {
    acc[`${p}N`] += r[`${p}N`] || 0;
    acc[`${p}Sum`] += r[`${p}Sum`] || 0;
    acc[`${p}Long`] += r[`${p}Long`] || 0;
    if (r[`${p}Min`] != null) acc[`${p}Min`] = acc[`${p}Min`] == null ? r[`${p}Min`] : Math.min(acc[`${p}Min`], r[`${p}Min`]);
    if (r[`${p}Max`] != null) acc[`${p}Max`] = acc[`${p}Max`] == null ? r[`${p}Max`] : Math.max(acc[`${p}Max`], r[`${p}Max`]);
  }
  return acc;
};
const minutes = (s) => (s == null ? null : Math.round(s / 6) / 10);
const finish = (acc) => ({
  units: acc.units,
  assemblyUnits: acc.aN,
  assemblyAvgMin: acc.aN ? minutes(acc.aSum / acc.aN) : null,
  assemblyMinMin: minutes(acc.aMin),
  assemblyMaxMin: minutes(acc.aMax),
  assemblyOver24h: acc.aLong, // units that sat > 24 h (hold / rework) — they pull the average up
  totalUnits: acc.tN,
  totalAvgMin: acc.tN ? minutes(acc.tSum / acc.tN) : null,
  totalMinMin: minutes(acc.tMin),
  totalMaxMin: minutes(acc.tMax),
  totalOver24h: acc.tLong,
});
const rollUp = (rows, keyFn, extra = () => ({})) => {
  const m = new Map();
  for (const r of rows) {
    const k = keyFn(r);
    if (!m.has(k)) m.set(k, { key: k, first: r, acc: emptyAgg() });
    add(m.get(k).acc, r);
  }
  return [...m.values()].map(({ key, first, acc }) => ({ key, ...extra(first), ...finish(acc) }));
};

/**
 * @param raw.units [{ d, s, model, line, units, aN, aSum, aMin, aMax, tN, tSum, tMin, tMax }]
 * @param raw.pairs [{ line, model, fromStation, fromName, toStation, toName, n, sum, min, max, pos }]
 */
export const buildFgCycleTime = (raw, { startDate, endDate, model = "", line = "" } = {}) => {
  const keep = (r) => (!model || r.model === model) && (!line || r.line === line);
  const units = raw.units.filter(keep).map((r) => ({ ...r, d: dayKey(r.d) }));
  const pairs = raw.pairs.filter(keep);

  const byModel = rollUp(units, (r) => r.model, (r) => ({ model: r.model, line: r.line }))
    .map(({ key, ...r }) => r)
    .sort((a, b) => b.units - a.units);
  const byLine = rollUp(units, (r) => r.line, (r) => ({ line: r.line })).map(({ key, ...r }) => r);
  const byShift = rollUp(units, (r) => r.s, (r) => ({ shift: r.s, label: r.s === "A" ? "Shift A (08–20)" : "Shift B (20–08)" }))
    .map(({ key, ...r }) => r)
    .sort((a, b) => a.shift.localeCompare(b.shift));
  const byDay = rollUp(units, (r) => r.d, (r) => ({ date: r.d }))
    .map(({ key, ...r }) => {
      const shift = (s) => finish(units.filter((u) => u.d === r.date && u.s === s).reduce(add, emptyAgg()));
      const a = shift("A"), b = shift("B");
      return { ...r, unitsA: a.units, assemblyAvgMinA: a.assemblyAvgMin, unitsB: b.units, assemblyAvgMinB: b.assemblyAvgMin };
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  // Station-to-station: time between consecutive station Complete stamps.
  const stMap = new Map();
  for (const p of pairs) {
    const k = `${p.line}|${p.fromStation}|${p.toStation}`;
    const row = stMap.get(k) || { line: p.line, fromStation: p.fromStation, fromName: p.fromName, toStation: p.toStation, toName: p.toName, n: 0, sum: 0, min: null, max: null, posSum: 0 };
    row.n += p.n;
    row.sum += p.sum;
    row.posSum += p.pos * p.n;
    row.min = row.min == null ? p.min : Math.min(row.min, p.min);
    row.max = row.max == null ? p.max : Math.max(row.max, p.max);
    stMap.set(k, row);
  }
  const lineUnits = Object.fromEntries(byLine.map((l) => [l.line, l.units]));
  const stations = [...stMap.values()]
    // Keep the route most units take: a hop seen on < 2% of a line's units is a rework / skip path.
    .filter((r) => r.n >= Math.max(1, 0.02 * (lineUnits[r.line] || 0)))
    .map((r) => ({
      line: r.line,
      step: `${r.fromName} → ${r.toName}`,
      fromName: r.fromName,
      toName: r.toName,
      units: r.n,
      avgMin: minutes(r.sum / r.n),
      minMin: minutes(r.min),
      maxMin: minutes(r.max),
      order: r.posSum / r.n,
    }))
    .sort((a, b) => a.line.localeCompare(b.line) || a.order - b.order);
  // Share of the line's total time each step takes (bottleneck = biggest share).
  for (const ln of new Set(stations.map((s) => s.line))) {
    const steps = stations.filter((s) => s.line === ln);
    const total = steps.reduce((s, x) => s + (x.avgMin || 0), 0);
    for (const s of steps) s.sharePct = total ? Math.round((s.avgMin * 1000) / total) / 10 : null;
  }

  const all = finish(units.reduce(add, emptyAgg()));
  const bottleneck = [...stations].sort((a, b) => (b.avgMin || 0) - (a.avgMin || 0))[0] || null;
  return {
    period: { startDate, endDate },
    filters: { model, line },
    rules: {
      end: "FG label print (Complete stamp) — FZ / CHOC: FZ-CHOC FG LABEL PRINT · SUS: SUS FG LABEL PRINTING",
      assembly: "Final assembly time: first stamp at component scan (FZ-CHOC COMP SCAN / SUS COMPONENT SCANNING 1) → FG print",
      total: "Total time: the unit's first stamp (foaming / post-foaming QA) → FG print",
      day: "Date and shift by FG print time; day runs 08:00 → 08:00, Shift A 08–20, Shift B 20–08",
    },
    kpis: { ...all, unitsWithoutCompScan: all.units - all.assemblyUnits, bottleneck: bottleneck && { step: `${bottleneck.line}: ${bottleneck.step}`, avgMin: bottleneck.avgMin } },
    byModel,
    byLine,
    byShift,
    byDay,
    stations,
    modelOptions: [...new Set(raw.units.map((r) => r.model))].sort(),
    lineOptions: [...new Set(raw.units.map((r) => r.line))].sort(),
  };
};
