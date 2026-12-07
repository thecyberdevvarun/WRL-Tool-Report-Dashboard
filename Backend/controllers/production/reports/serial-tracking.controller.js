import sql from "mssql";
import { dbConfig1 } from "../../../config/db.config.js";
import { tryCatch } from "../../../utils/try-catch.js";
import { AppError } from "../../../utils/app-error.js";
import { convertToIST } from "../../../utils/convert-to-ist.js";

// ═══════════════════════════════════════════════════════════════════
// Serial Tracking Report — one row per FG unit whose production STARTED
// (first stage scan) in the selected range: its Foaming / Assembly / FG
// serials, asset & customer codes, current stage, unloading and dispatch.
//
// Bulk version of the Consolidated Report's Unit Summary — same rules:
//   labels   ProcessStageLabel: F… = foaming, S… = assembly, 4… = FG
//   stage    in-progress stage first, else last completed
//   status   DISPATCHED > HOLD > UNLOADED > REWORK > <current stage> > NOT STARTED
// Only FG models (Material.Type 100) — sub-assemblies such as foamed lids
// (Type 400) have their own PSNo and are not units.
// Unloading/dispatch come from WWMS through the linked server, each pulled in
// ONE OPENQUERY (rows since the range start) into an indexed temp table.
// Read-only: the only writes are session temp tables.
// ═══════════════════════════════════════════════════════════════════

const MAX_RANGE_DAYS = 31; // ~1,700 units/day — keeps the payload and the browser table manageable

// OPENQUERY needs a literal — validated, unambiguous ISO format only.
const isoLiteral = (d) => {
  if (Number.isNaN(d.getTime())) throw new AppError("Invalid datetime value.", 400);
  return d.toISOString().slice(0, 19); // yyyy-mm-ddThh:mm:ss
};

const buildQuery = (wwmsFrom) => `
  SET NOCOUNT ON;

  IF OBJECT_ID('tempdb..#Units') IS NOT NULL DROP TABLE #Units;
  IF OBJECT_ID('tempdb..#Unl')   IS NOT NULL DROP TABLE #Unl;
  IF OBJECT_ID('tempdb..#Dm')    IS NOT NULL DROP TABLE #Dm;

  -- 1. Units whose FIRST stage scan falls in the range (FG models only)
  SELECT c.PSNo, MIN(ISNULL(pr.StartedOn, pr.CompletedOn)) AS StartTime
  INTO #Units
  FROM (SELECT DISTINCT PSNo FROM ProcessRouting WITH (NOLOCK)
        WHERE ISNULL(StartedOn, CompletedOn) BETWEEN @start AND @end) c
  JOIN ProcessOrder po WITH (NOLOCK) ON po.PSNo = c.PSNo
  JOIN Material     m  WITH (NOLOCK) ON m.MatCode = po.Material AND m.Type = 100
  JOIN ProcessRouting pr WITH (NOLOCK) ON pr.PSNo = c.PSNo AND pr.Status IN (1, 2)
  GROUP BY c.PSNo
  HAVING MIN(ISNULL(pr.StartedOn, pr.CompletedOn)) >= @start;
  CREATE CLUSTERED INDEX IX_Units ON #Units (PSNo);

  -- 2. WWMS unloading + dispatch (latest row per FG serial)
  CREATE TABLE #Unl (
      FGSerialNo NVARCHAR(100) COLLATE DATABASE_DEFAULT PRIMARY KEY,
      UnloadedOn DATETIME);
  INSERT INTO #Unl
  SELECT FGSerialNo, UnloadedOn FROM OPENQUERY([10.100.95.134],
     'SELECT FGSerialNo, MAX(DateTime) AS UnloadedOn
      FROM WWMS.dbo.DispatchUnloading WITH (NOLOCK)
      WHERE DateTime >= ''${wwmsFrom}'' AND FGSerialNo IS NOT NULL
      GROUP BY FGSerialNo');

  CREATE TABLE #Dm (
      FGSerialNo   NVARCHAR(100) COLLATE DATABASE_DEFAULT PRIMARY KEY,
      Session_ID   NVARCHAR(50),
      Vehicle_No   NVARCHAR(50),
      AddedOn      DATETIME,
      LatestStatus NVARCHAR(50));
  INSERT INTO #Dm
  SELECT FGSerialNo, Session_ID, Vehicle_No, AddedOn, LatestStatus FROM OPENQUERY([10.100.95.134],
     'SELECT FGSerialNo, Session_ID, Vehicle_No, AddedOn, LatestStatus FROM (
        SELECT dm.FGSerialNo, dm.Session_ID, td.Vehicle_No, dm.AddedOn, td.LatestStatus,
               ROW_NUMBER() OVER (PARTITION BY dm.FGSerialNo ORDER BY dm.AddedOn DESC) AS rn
        FROM WWMS.dbo.DispatchMaster dm WITH (NOLOCK)
        LEFT JOIN WWMS.dbo.Tracking_Document td WITH (NOLOCK) ON td.Document_ID = dm.Document_ID
        WHERE dm.AddedOn >= ''${wwmsFrom}'' AND dm.FGSerialNo IS NOT NULL) x
      WHERE rn = 1');

  -- 3. One row per unit
  ;WITH Base AS (
    SELECT
      u.PSNo,
      u.StartTime,
      mat.Name                                       AS ModelName,
      lbl.Foaming, lbl.Assembly, lbl.FGLabel,
      mb.Serial  AS MbSerial, mb.Alias AS MbAlias,
      mb.VSerial, mb.Serial2, mb.Status AS MbStatus,
      stg.Station, stg.StageTime,
      rw.ReworkStation
    FROM #Units u
    JOIN ProcessOrder po WITH (NOLOCK) ON po.PSNo = u.PSNo
    LEFT JOIN Material mat WITH (NOLOCK) ON mat.MatCode = po.Material
    OUTER APPLY (
      SELECT MAX(CASE WHEN BarcodeNo LIKE 'F%' THEN BarcodeNo END) AS Foaming,
             MAX(CASE WHEN BarcodeNo LIKE 'S%' THEN BarcodeNo END) AS Assembly,
             MAX(CASE WHEN BarcodeNo LIKE '4%' THEN BarcodeNo END) AS FGLabel
      FROM ProcessStageLabel WITH (NOLOCK) WHERE PSNo = u.PSNo) lbl
    OUTER APPLY (
      SELECT TOP 1 b.Serial, b.Alias, b.VSerial, b.Serial2, b.Status
      FROM MaterialBarcode b WITH (NOLOCK)
      WHERE b.DocNo = u.PSNo AND b.Type IN (100, 400)
      ORDER BY CASE b.Type WHEN 100 THEN 0 ELSE 1 END) mb
    OUTER APPLY (
      SELECT TOP 1 w.Name AS Station,
             CASE WHEN pr.Status = 1 THEN ISNULL(pr.StartedOn, pr.CompletedOn)
                  ELSE ISNULL(pr.CompletedOn, pr.StartedOn) END AS StageTime
      FROM ProcessRouting pr WITH (NOLOCK)
      JOIN WorkCenter w ON w.StationCode = pr.StationCode
      WHERE pr.PSNo = u.PSNo AND pr.Status IN (1, 2)
      ORDER BY CASE WHEN pr.Status = 1 THEN 0 ELSE 1 END,
               ISNULL(pr.CompletedOn, pr.StartedOn) DESC) stg
    OUTER APPLY (
      SELECT TOP 1 w.Name AS ReworkStation
      FROM InspectionHeader ih WITH (NOLOCK)
      JOIN InspectionTrans  it WITH (NOLOCK) ON it.InspectionLotNo = ih.InspectionLotNo
      JOIN ProcessRouting   pr WITH (NOLOCK) ON pr.PSNo = ih.DocNo AND pr.ProcessCode = ih.Process
      JOIN WorkCenter       w  ON w.StationCode = pr.StationCode
      WHERE ih.DocNo = u.PSNo AND it.NextAction = 1
        AND pr.StartedOn IS NOT NULL AND pr.CompletedOn IS NULL
      ORDER BY pr.StartedOn DESC) rw
  ),
  Resolved AS (
    SELECT b.*,
      COALESCE(b.FGLabel,
               CASE WHEN b.MbSerial NOT LIKE '[FfSs]%' THEN b.MbSerial END) AS FGSerial,
      COALESCE(b.Assembly,
               CASE WHEN b.MbAlias  LIKE '[Ss]%' THEN b.MbAlias  END,
               CASE WHEN b.MbSerial LIKE '[Ss]%' THEN b.MbSerial END)      AS AssemblySerial
    FROM Base b
  )
  SELECT
    r.ModelName,
    r.Foaming                                   AS FoamingSerial,
    r.AssemblySerial,
    r.FGSerial,
    NULLIF(r.VSerial, '')                       AS AssetTag,
    -- Serial2 holds "NFC_UID/CustomerQR" (or only CustomerQR when no '/')
    NULLIF(CASE WHEN CHARINDEX('/', r.Serial2) > 0
                THEN SUBSTRING(r.Serial2, CHARINDEX('/', r.Serial2) + 1, LEN(r.Serial2))
                ELSE r.Serial2 END, '')         AS CustomerQR,
    NULLIF(CASE WHEN CHARINDEX('/', r.Serial2) > 0
                THEN LEFT(r.Serial2, CHARINDEX('/', r.Serial2) - 1) END, '') AS NFC_UID,
    r.Station                                   AS CurrentStage,
    r.StageTime                                 AS StageDateTime,
    unl.UnloadedOn                              AS UnloadingDateTime,
    dm.Session_ID                               AS SessionID,
    dm.Vehicle_No                               AS VehicleNo,
    dm.AddedOn                                  AS DispatchDateTime,
    CASE
      WHEN dm.LatestStatus = 'Completed'                 THEN 'DISPATCHED'
      WHEN r.MbStatus = 11 OR EXISTS (
             SELECT 1 FROM DispatchHold dh WITH (NOLOCK)
             WHERE dh.ReleasedDateTime IS NULL
               AND dh.Serial IN (r.Foaming, r.AssemblySerial, r.FGSerial, r.MbSerial))
                                                         THEN 'HOLD'
      WHEN unl.FGSerialNo IS NOT NULL                    THEN 'UNLOADED'
      WHEN r.ReworkStation IS NOT NULL                   THEN 'REWORK'
      WHEN r.Station IS NOT NULL                         THEN 'IN PROCESS'
      ELSE 'NOT STARTED'
    END                                         AS Status,
    r.ReworkStation
  FROM Resolved r
  LEFT JOIN #Unl unl ON unl.FGSerialNo = r.FGSerial
  LEFT JOIN #Dm  dm  ON dm.FGSerialNo  = r.FGSerial
  ORDER BY r.StartTime;

  DROP TABLE #Units; DROP TABLE #Unl; DROP TABLE #Dm;
`;

export const getSerialTrackingReport = tryCatch(async (req, res) => {
  const { startDate, endDate } = req.query;
  if (!startDate || !endDate) {
    throw new AppError("Missing required query parameters: startDate and endDate.", 400);
  }

  const istStart = convertToIST(startDate);
  const istEnd = convertToIST(endDate);
  if (Number.isNaN(istStart.getTime()) || Number.isNaN(istEnd.getTime()))
    throw new AppError("Invalid datetime value.", 400);
  if (istEnd < istStart) throw new AppError("End time must be after start time.", 400);
  if ((istEnd - istStart) / 86_400_000 > MAX_RANGE_DAYS)
    throw new AppError(`Please select at most ${MAX_RANGE_DAYS} days.`, 400);

  const pool = await new sql.ConnectionPool({
    ...dbConfig1,
    requestTimeout: 300_000,
  }).connect();
  try {
    const result = await pool
      .request()
      .input("start", sql.DateTime, istStart)
      .input("end", sql.DateTime, istEnd)
      .query(buildQuery(isoLiteral(istStart)));
    const data = result.recordsets.at(-1) ?? [];

    res.status(200).json({
      success: true,
      message: "Serial Tracking Report fetched successfully.",
      data,
      totalCount: data.length,
    });
  } finally {
    await pool.close();
  }
});
