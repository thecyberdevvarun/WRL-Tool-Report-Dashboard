# Part Process (IoT) — Calculations Reference

What every Part Process page and the shift-end email calculate, the exact
formulas, and where the data comes from. **Updated December 2026**: all pages
(Production Report, Dashboard/Overview, OEE Report, Downtime Report, Hourly
Report, Quality Report) and the shift-end email now share **one calculation**,
so they always show the same numbers for the same window.

| Where | File |
|---|---|
| Shared calculation (frontend) | `Frontend/src/utils/partProcessMetrics.js` |
| Building blocks (frontend) | `Frontend/src/utils/productionLogic.js` |
| Dashboard/Overview/OEE Report wrapper | `computeOEE` in `Frontend/src/pages/IOT/PartProcess/usePartProcessOEE.js` |
| Email (backend port — keep in sync) | `Backend/utils/production-logic.js`, `Backend/services/shift-report.service.js`, `Backend/services/report-data.service.js` |

Reconciled against live data for 30-Jul and 31-Jul-2026 Shift 1: every page
and the email give the same Components, Downtime, Run time and OEE.

---

## 1. Data sources (database `Tool_Report_WRL_LIVE`)

| Table | What it holds | Written by |
|---|---|---|
| `PartProcessEvents` | Machine events — one row per stroke (`Production`), stop (`Downtime`) or break (`Shift Break`): `EventId, EventDate, ShiftName, EventType, Barcode, StartTime, EndTime, Duration, PartsQty, PartsQuality` | FactoryOS sync (`cron-jobs/factory-os-sync.js` → `scripts/sync-factoryos-part-process-events.py`) |
| `PartProcessSyncLog` | One row per sync run (status, rows synced, message) | FactoryOS sync |
| `MaterialConfigs` | Per part: `SapCode, PartName, NoOfSheet, ActualComponentsPerSheet, PncLoadingUnloading` (loading/unloading allowance, s), `DefinedComponentCycleTime` (Standard CT, s per component) | Master Config → Material Config |
| `ProductionPlans` | `SapCode, MachineName, TargetQty, PlanDate, Shift, Status` | Master Config → Planning Config |
| `ShiftConfigs`, `ShiftConfigHistory` | Shift windows and breaks (current + history) | Master Config → Shift Config |
| `Machines`, `MachineShiftAllocations(+History)` | Machine identity, power profile, shift allocation | Master Config → Machine Config |
| `DowntimeReasons`, `QualityDefects`, `MasterDepartments`, `CheckpointLibrary` | Master lists | Master Config |
| `PartProcessDowntimeLog` | Operator-logged downtime reasons | Dashboard downtime form |
| `PartProcessQualityLog` | Operator-logged inspections: `InspectedQty, RejectedQty, Defect…` | Dashboard quality form |
| `Alerts` | Shift-end KPI alerts (LowOEE, HighDowntime, HighRejectRate) | Shift-end cron |

**EventDate** is the **calendar date** the event happened on (since the sync
fix of ~16/20-Jul-2026). Older rows (Feb–mid-Jul 2026) used the date the shift
*started*, so a night shift's 00:00–08:00 part sits under the previous date —
reports for those older dates can be a little off around midnight.

---

## 2. Which records belong to a window

Used for every page query and for one shift occurrence in the email.

```
absolute time = EventDate + StartTime        (end before start → ends next day)
window        = [start, end)                 (end is EXCLUSIVE)
in window     = event STARTS inside the window
```

* A **Downtime / Shift Break** event that crosses the window edge is **clipped**
  to the window and re-tagged to the shift running at the window start (e.g. a
  night stop 07:41 → 08:11 counts 08:00 → 08:11 in Shift 1).
  Production strokes are never clipped.
* **Placeholder events** — a single `Production` event longer than **10 min**
  (or ending before it starts, e.g. 08:00 → 01:17 next day) — are **ignored**:
  they are sync artefacts, not strokes.
* **Shift view** (Dashboard, email) = the shift's configured window on the date
  (Shift 1 08:00–20:00, Shift 2 20:00 → 08:00 next day), *not* the ShiftName tag.
* **Breaks**: `Shift Break` events, and any Downtime tagged with a name that is
  not a configured shift (`Lunch`, `Dinner`), are scheduled time — never
  downtime. Strokes made during a break count, in the surrounding shift.

---

## 3. Building blocks

### 3.1 Components
```
punching part = NoOfSheet > 0 AND ActualComponentsPerSheet > 0
components    = PartsQty × NoOfSheet × ActualComponentsPerSheet   (else PartsQty)
```
Part lookup: every number in the program name/barcode is tried against
`MaterialConfigs.SapCode`, longest first (exact → leading-zero-stripped →
contained in `PartName`).

### 3.2 Downtime vs Idle
```
stop < 10 min → "Downtime" (brief stop)      stop ≥ 10 min → "Idle"
```
Downtime minutes are always **merged** first: overlapping / nested stop
records cover the same clock time once.

A stop is charged to the part that ran **before** it in the same shift; a stop
**before the shift's first part** goes to the part that ran **next** (it is no
longer dropped).

### 3.3 Measured time between strokes
For back-to-back strokes of the **same part** (no other part, downtime or break
in between), measured from the latest stroke end so far (near-duplicate strokes
overlap):

```
gap          = next stroke start − previous stroke end
loading      = min(gap, PncLoadingUnloading)            → part of Actual Time
beyond       = gap − loading
  gap ≤ 60 s → Slow Loading   (speed loss)
  gap > 60 s → Minor Stop     (a pause the machine never logged as downtime)
```
0-qty `Production` events count as machine time (rework / split cycles).

### 3.4 Time columns (per part row, and summed)
```
Actual Time   = Σ stroke time (overlaps once) + loading within allowance
Downtime      = merged Downtime + Idle (breaks excluded)
Slow Loading  = Σ beyond, gaps ≤ 60 s
Minor Stops   = Σ beyond, gaps > 60 s          (hover/export: start–end of each)
Total Time    = Actual + Downtime + Slow Loading + Minor Stops
```
For a shift: **Σ Total Time = shift length − logged break time − unlogged part
changes**. Example 30-Jul Shift 1: 720 − 30 lunch = **690** ✅;
31-Jul: 690 − 3.9 unlogged part change = **687**.

Started = first event of the part; Completed = latest end of its events.

---

## 4. OEE (per part and per shift)

Independent of Plan Qty:

```
Operating Time = Actual Time + Slow Loading + Minor Stops
A  = Operating Time / (Operating Time + Downtime)
P  = Ideal Time / Operating Time,   Ideal Time = Components × Standard CT
     (capped at 100 %; no Standard CT → P and OEE shown as "—")
Q  = Accepted / Components           Accepted = Components − quality-log rejects
OEE = A × P × Q          (= good ideal time ÷ Total Time)
```

**Totals (TOTAL row, header card, Dashboard, OEE Report, email "Machine OEE")**
are **time-weighted** over the produced parts — the same formulas on summed
times, **not** an average of row percentages. Each part's ideal time is capped
at its own operating time first, so a part with a wrong (too slow) Standard CT
cannot hide other parts' speed losses.

Rows with nothing produced show "—", never 0 %.

Example — 31-Jul Shift 1: A 65.3 % × P 75.9 % × Q 100 % = **OEE 49.6 %**.

Required Time (= Plan Qty × Standard CT) and Plan Qty are still shown for
plan tracking but are no longer part of OEE. With no Planning Config entry the
plan falls back to ceil(Components × 1.05).

---

## 5. Page notes

| Page | Shows |
|---|---|
| **Production Report** | One row per date + shift + part, in production order (earliest Started first; planned-but-not-produced rows last). Time columns, Slow Loading, Minor Stops (+ optional Minor Stop Times), Total Time, A/P/Q/OEE. |
| **Dashboard / Overview** | Same totals for "Today" (08:00 → 08:00 next day, end exclusive) or the selected shift's window. |
| **OEE Report** | Same totals for the queried range; daily rows per EventDate. Quality-log rejects override Q. |
| **Downtime Report** | Merged Downtime / Idle, changeovers (gap between parts − 5 min standard), reasons from the downtime log. |
| **Hourly Report** | Per clock hour: Components, downtime (merged stops split across the hours they cover), **Target** and **Achieved %**. |
| **Quality Report** | Components (placeholders excluded) vs quality-log rejects. |

### Hourly Target
```
available = minutes of the hour inside the window − logged break minutes
target    = Σ over parts running that hour:
              (part's share of stroke time) × available ÷ Standard CT
```
An hour with no stroke uses the part on the machine (last before, else next),
so a breakdown hour shows its lost target. Parts without Standard CT add no
target. The tea break is not logged by the machine, so it is not subtracted.

---

## 6. Shift-end email (`cron-jobs/shift-end-report.js`)

Attaches the **Production Report** and **Downtime Report** (Excel) for the shift
that just ended, built server-side with the same rules as §2–§4:
`buildShiftReport` (rows, totals, cards: Runtime, Downtime, Idle, Slow
loading, Minor stops, Machine OEE) and `buildDowntimeReportBlocks` (events,
changeovers, Loss Summary with merged Total Downtime). Alerts compare the shift
OEE / downtime / reject rate against the thresholds; an OEE of "—" never alerts.

---

## 7. Known limitations

* **Duplicate strokes**: the feed sometimes sends one stroke twice (two event
  ids, same start). Time is counted once, but **Components** still include the
  duplicate (e.g. 30-Jul 1127020: 711 shown, 657 real).
* **Changeover overrun** (Downtime Report) can overlap logged downtime when the
  machine logged the part-change gap as downtime too — don't add the two.
* **Unlogged part changes** (gap between two different parts with no downtime
  event) are in no time column yet, so Σ Total Time can be a few minutes short.
* **Standard CT / loading allowance quality**: e.g. 1127020 Standard CT 18 s was
  not updated when components per sheet changed 1 → 3 (should be ≈ 6 s);
  1143132 loading allowance is 0 s (measured ≈ 33 s). 361 materials have no
  Standard CT.
* **Q** is 100 % unless rejects are logged — the machine's quality flag is
  always GOOD.
