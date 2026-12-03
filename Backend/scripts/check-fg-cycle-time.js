// Self-check for the FG cycle-time roll-ups. Run: node scripts/check-fg-cycle-time.js  (no DB)
import assert from "node:assert/strict";
import { buildFgCycleTime } from "../utils/fg-cycle-time.js";

const row = (d, s, model, line, units, aSec, tSec, extra = {}) => ({
  d, s, model, line, units,
  aN: units, aSum: aSec * units, aMin: aSec, aMax: aSec, aLong: aSec > 86400 ? units : 0,
  tN: units, tSum: tSec * units, tMin: tSec, tMax: tSec, tLong: tSec > 86400 ? units : 0, ...extra,
});
const out = buildFgCycleTime({
  units: [
    row("2026-06-01", "A", "M1", "FZ / CHOC Line", 2, 3600, 7200),      // 60 min / 120 min
    row("2026-06-01", "B", "M1", "FZ / CHOC Line", 1, 7200, 90000),     // 120 min / 1500 min (> 24 h)
    row("2026-06-02", "A", "M2", "SUS Line", 1, 600, 1200),
  ],
  pairs: [
    { line: "FZ / CHOC Line", model: "M1", fromStation: 1, fromName: "A", toStation: 2, toName: "B", n: 3, sum: 300, min: 60, max: 120, pos: 2 },
    { line: "FZ / CHOC Line", model: "M1", fromStation: 2, fromName: "B", toStation: 3, toName: "C", n: 3, sum: 900, min: 120, max: 600, pos: 3 },
  ],
}, { startDate: "2026-06-01", endDate: "2026-06-02" });

assert.equal(out.kpis.units, 4);
assert.equal(out.kpis.assemblyAvgMin, Math.round(((2 * 3600 + 7200 + 600) / 4 / 60) * 10) / 10);
assert.equal(out.kpis.assemblyMinMin, 10);
assert.equal(out.kpis.assemblyMaxMin, 120);
assert.equal(out.kpis.totalOver24h, 1);
const m1 = out.byModel.find((m) => m.model === "M1");
assert.equal(m1.units, 3);
assert.equal(m1.assemblyAvgMin, 80);            // (60 + 60 + 120) / 3
const d1 = out.byDay.find((d) => d.date === "2026-06-01");
assert.equal(d1.unitsA, 2);
assert.equal(d1.assemblyAvgMinB, 120);
assert.deepEqual(out.stations.map((s) => s.step), ["A → B", "B → C"]); // in route order
assert.equal(out.stations[1].avgMin, 5);         // 900 s / 3 units
assert.equal(out.kpis.bottleneck.avgMin, 5);
const sus = buildFgCycleTime({ units: [row("2026-06-02", "A", "M2", "SUS Line", 1, 600, 1200), row("2026-06-01", "A", "M1", "FZ / CHOC Line", 1, 60, 60)], pairs: [] },
  { startDate: "2026-06-01", endDate: "2026-06-02", line: "SUS Line" });
assert.equal(sus.kpis.units, 1);
assert.deepEqual(sus.lineOptions, ["FZ / CHOC Line", "SUS Line"]);
console.log("fg cycle-time checks passed");
