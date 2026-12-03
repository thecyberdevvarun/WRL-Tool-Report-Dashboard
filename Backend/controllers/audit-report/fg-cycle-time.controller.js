import sql from "mssql";
import { tryCatch } from "../../utils/try-catch.js";
import { AppError } from "../../utils/app-error.js";
import { buildFgCycleTime } from "../../utils/fg-cycle-time.js";
import { dbConfig1 } from "../../config/db.config.js";

// GET /audit-report/fg-cycle-time?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD[&model=&line=]
// How long units take to reach FG label print: from the first final-assembly
// station (component scan) and from the very first stamp (foaming), plus the
// time between consecutive stations. Units are picked by their FG print time.

// No range limit, so long ranges get their own pool with a longer query
// timeout than the shared 60 s (a month takes ~10 s, a year ~2 min).
// ponytail: one cached pool; add a result cache if long ranges get run often.
let _pool = null;
const getPool = async () => {
  if (_pool?.connected) return _pool;
  _pool = await new sql.ConnectionPool({ ...dbConfig1, requestTimeout: 600_000 }).connect();
  _pool.on("error", (err) => {
    console.error("[FG cycle time pool]", err.message);
    _pool = null;
  });
  return _pool;
};

const parseRange = (q) => {
  const ok = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && !Number.isNaN(new Date(s).getTime());
  if (!ok(q.startDate) || !ok(q.endDate)) throw new AppError("startDate and endDate are required (YYYY-MM-DD)", 400);
  const days = (new Date(q.endDate) - new Date(q.startDate)) / 864e5;
  if (days < 0) throw new AppError("endDate must be on or after startDate", 400);
  return { startDate: q.startDate, endDate: q.endDate };
};

// One batch, temp tables scoped to it. Station 0 rows are system stamps with
// no work centre and are ignored. Stamps after the FG print are ignored too.
const QUERY = `
  SET NOCOUNT ON;
  DECLARE @from datetime = DATEADD(HOUR, 8,  CAST(@startDate AS datetime));
  DECLARE @to   datetime = DATEADD(HOUR, 32, CAST(@endDate   AS datetime));

  -- Units whose FG label print completed in the period (a reprint keeps the last one)
  SELECT a.PSNo, MAX(a.ActivityOn) AS fgAt, MIN(a.StationCode) AS fgSt
  INTO #fg
  FROM ProcessActivity a
  WHERE a.StationCode IN (1220010, 1230017) AND a.ActivityType = 5
    AND a.ActivityOn >= @from AND a.ActivityOn < @to
  GROUP BY a.PSNo;

  -- Per unit: first stamp, first component-scan stamp, model
  SELECT f.PSNo, f.fgAt, f.fgSt,
         MIN(p.ActivityOn) AS firstAt,
         MIN(CASE WHEN p.StationCode IN (1220005, 1230013) THEN p.ActivityOn END) AS compAt,
         -- VISI coolers share the FZ / CHOC line but take their own VISI stations
         MAX(CASE WHEN p.StationCode BETWEEN 1260014 AND 1260019 THEN 1 ELSE 0 END) AS isVisi,
         (SELECT TOP 1 c.Name FROM MaterialBarcode b JOIN Material c ON c.MatCode = b.Material
           WHERE b.DocNo = f.PSNo AND b.Type NOT IN (0, 200)) AS model
  INTO #u
  FROM #fg f
  JOIN ProcessActivity p ON p.PSNo = f.PSNo AND p.StationCode <> 0 AND p.ActivityOn <= f.fgAt
  GROUP BY f.PSNo, f.fgAt, f.fgSt;
  DELETE FROM #u WHERE model IS NULL;
  UPDATE #u SET fgSt = 1260000 WHERE isVisi = 1 AND fgSt = 1220010;  -- report key for the VISI route  -- not an FG unit (same filter as production counts)

  -- 1) aggregates per FG day × shift × model × line (seconds)
  SELECT CAST(DATEADD(HOUR, -8, fgAt) AS date) AS d,
         CASE WHEN DATEPART(HOUR, fgAt) BETWEEN 8 AND 19 THEN 'A' ELSE 'B' END AS s,
         model, fgSt,
         COUNT(*) AS units,
         COUNT(compAt) AS aN,
         SUM(DATEDIFF_BIG(SECOND, compAt, fgAt)) AS aSum,
         MIN(DATEDIFF_BIG(SECOND, compAt, fgAt)) AS aMin,
         MAX(DATEDIFF_BIG(SECOND, compAt, fgAt)) AS aMax,
         SUM(CASE WHEN DATEDIFF_BIG(SECOND, compAt, fgAt) > 86400 THEN 1 ELSE 0 END) AS aLong,
         COUNT(firstAt) AS tN,
         SUM(DATEDIFF_BIG(SECOND, firstAt, fgAt)) AS tSum,
         MIN(DATEDIFF_BIG(SECOND, firstAt, fgAt)) AS tMin,
         MAX(DATEDIFF_BIG(SECOND, firstAt, fgAt)) AS tMax,
         SUM(CASE WHEN DATEDIFF_BIG(SECOND, firstAt, fgAt) > 86400 THEN 1 ELSE 0 END) AS tLong
  FROM #u
  GROUP BY CAST(DATEADD(HOUR, -8, fgAt) AS date),
           CASE WHEN DATEPART(HOUR, fgAt) BETWEEN 8 AND 19 THEN 'A' ELSE 'B' END, model, fgSt;

  -- 2) station-to-station: first Complete stamp per station, then time from the previous one
  WITH done AS (
    SELECT p.PSNo, p.StationCode, MIN(p.ActivityOn) AS t
    FROM #u u
    JOIN ProcessActivity p ON p.PSNo = u.PSNo AND p.ActivityType = 5 AND p.StationCode <> 0 AND p.ActivityOn <= u.fgAt
    GROUP BY p.PSNo, p.StationCode
  ), seq AS (
    SELECT PSNo, StationCode, t,
           ROW_NUMBER() OVER (PARTITION BY PSNo ORDER BY t) AS pos,
           LAG(StationCode) OVER (PARTITION BY PSNo ORDER BY t) AS prevSt,
           LAG(t) OVER (PARTITION BY PSNo ORDER BY t) AS prevT
    FROM done
  )
  SELECT u.fgSt, u.model, q.prevSt AS fromStation, ISNULL(w1.Name, CONCAT('Station ', q.prevSt)) AS fromName,
         q.StationCode AS toStation, ISNULL(w2.Name, CONCAT('Station ', q.StationCode)) AS toName,
         COUNT(*) AS n,
         SUM(DATEDIFF_BIG(SECOND, q.prevT, q.t)) AS sum,
         MIN(DATEDIFF_BIG(SECOND, q.prevT, q.t)) AS min,
         MAX(DATEDIFF_BIG(SECOND, q.prevT, q.t)) AS max,
         AVG(CAST(q.pos AS float)) AS pos
  FROM seq q
  JOIN #u u ON u.PSNo = q.PSNo
  LEFT JOIN WorkCenter w1 ON w1.StationCode = q.prevSt
  LEFT JOIN WorkCenter w2 ON w2.StationCode = q.StationCode
  WHERE q.prevSt IS NOT NULL
  GROUP BY u.fgSt, u.model, q.prevSt, w1.Name, q.StationCode, w2.Name;

  DROP TABLE #u; DROP TABLE #fg;`;

const LINE = { 1220010: "FZ / CHOC Line", 1260000: "VISI Line", 1230017: "SUS Line" };
const num = (v) => (v == null ? null : Number(v)); // DATEDIFF_BIG comes back as a string

export const getFgCycleTime = tryCatch(async (req, res) => {
  const range = parseRange(req.query);
  const pool = await getPool();
  const result = await pool.request()
    .input("startDate", sql.VarChar(10), range.startDate)
    .input("endDate", sql.VarChar(10), range.endDate)
    .query(QUERY);
  const [unitRows = [], pairRows = []] = result.recordsets;

  const data = buildFgCycleTime(
    {
      units: unitRows.map((r) => ({
        d: r.d, s: r.s, model: r.model, line: LINE[r.fgSt] || `Station ${r.fgSt}`, units: r.units,
        aN: r.aN, aSum: num(r.aSum), aMin: num(r.aMin), aMax: num(r.aMax), aLong: r.aLong,
        tN: r.tN, tSum: num(r.tSum), tMin: num(r.tMin), tMax: num(r.tMax), tLong: r.tLong,
      })),
      pairs: pairRows.map((r) => ({
        line: LINE[r.fgSt] || `Station ${r.fgSt}`, model: r.model,
        fromStation: r.fromStation, fromName: r.fromName, toStation: r.toStation, toName: r.toName,
        n: r.n, sum: num(r.sum), min: num(r.min), max: num(r.max), pos: r.pos,
      })),
    },
    {
      ...range,
      model: String(req.query.model || "").slice(0, 200),
      line: String(req.query.line || "").slice(0, 100),
    },
  );
  res.status(200).json({ success: true, data });
});
