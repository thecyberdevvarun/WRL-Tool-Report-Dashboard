import { buildSectionsExcel } from "./report-excel.service.js";

// FG serials that were label-printed (FG Label Printing stations, same rule as
// the Unloading Status report) since REPORT_START but never scanned into
// WWMS.dbo.DispatchUnloading. Read-only: the only writes go to session temp tables.
//
// Unloaded serials are pulled in ONE OPENQUERY call into an indexed temp table
// (instead of Unloading Status's 200-serial batches) so the anti-join over the
// full range stays set-based and runs in a few seconds.
// The unloading pull starts a month before REPORT_START as a safety margin.
export const REPORT_START = "2026-08-01";
const UNLOADING_FROM = "2026-07-01";

const QUERY = `
  SET NOCOUNT ON;

  IF OBJECT_ID('tempdb..#Unloaded') IS NOT NULL DROP TABLE #Unloaded;
  CREATE TABLE #Unloaded (
      FgserialNo NVARCHAR(100) COLLATE DATABASE_DEFAULT
          PRIMARY KEY WITH (IGNORE_DUP_KEY = ON)
  );

  INSERT INTO #Unloaded (FgserialNo)
  SELECT FGSerialNo
  FROM OPENQUERY([10.100.95.134],
      'SELECT FGSerialNo FROM WWMS.dbo.DispatchUnloading WITH (NOLOCK)
       WHERE DateTime >= ''${UNLOADING_FROM}'' AND FGSerialNo IS NOT NULL');

  -- Label print time = when the unit was scanned at the station (StartedOn).
  -- CompletedOn can be stamped weeks later when a routing step is closed late
  -- (e.g. 42533260611081: printed + unloaded 26 Jun, CompletedOn 25 Aug).
  ;WITH LabelPrint AS (
      SELECT PSNo, MIN(ISNULL(StartedOn, CompletedOn)) AS LabelPrintDate
      FROM   ProcessRouting WITH (NOLOCK)
      WHERE  StationCode IN (1220010, 1230017)
        AND  Status      = 2
        AND  CompletedOn >= '${REPORT_START}'
      GROUP BY PSNo
      HAVING MIN(ISNULL(StartedOn, CompletedOn)) >= '${REPORT_START}'
  )
  SELECT
      m.Name                                   AS ModelName,
      b.Serial                                 AS FGSerialNo,
      NULLIF(b.VSerial, '')                    AS AssetTag,
      -- Serial2 holds "NFC_UID/CustomerQR" (or only CustomerQR when no '/')
      NULLIF(CASE WHEN CHARINDEX('/', b.Serial2) > 0
                  THEN SUBSTRING(b.Serial2, CHARINDEX('/', b.Serial2) + 1, LEN(b.Serial2))
                  ELSE b.Serial2 END, '')      AS CustomerQR,
      NULLIF(CASE WHEN CHARINDEX('/', b.Serial2) > 0
                  THEN LEFT(b.Serial2, CHARINDEX('/', b.Serial2) - 1)
             END, '')                          AS NFC_UID,
      FORMAT(lp.LabelPrintDate, 'MMM-yy')      AS Month,
      DATEDIFF(DAY, lp.LabelPrintDate, GETDATE()) AS AgeDays,   -- days since FG label print
      lp.LabelPrintDate
  FROM LabelPrint lp
  INNER JOIN MaterialBarcode b WITH (NOLOCK)
          ON b.DocNo = lp.PSNo
         AND b.Type   = 100    -- FG barcodes only (400 = sub-assembly / non-FG)
         AND b.Status <> 99    -- 99 = scrapped build, e.g. 92796261100001
  LEFT  JOIN Material m ON m.MatCode = b.Material
  WHERE NOT EXISTS (SELECT 1 FROM #Unloaded u WHERE u.FgserialNo = b.Serial)
  ORDER BY lp.LabelPrintDate ASC;

  DROP TABLE #Unloaded;
`;

/** Pending rows, oldest first. `pool` must be on the Garuda DB (dbConfig1). */
export const getUnloadingPendingRows = async (pool) => {
  const result = await pool.request().query(QUERY);
  return result.recordsets.at(-1) ?? [];
};

/** [{ month, count }] in row order (oldest month first). */
export const summarizeByMonth = (rows) => {
  const map = new Map();
  rows.forEach((r) => map.set(r.Month, (map.get(r.Month) || 0) + 1));
  return [...map.entries()].map(([month, count]) => ({ month, count }));
};

const EXCEL_COLUMNS = [
  { label: "Model Name", value: (r) => r.ModelName ?? "" },
  { label: "FG Serial No.", value: (r) => r.FGSerialNo ?? "" },
  { label: "Asset Tag", value: (r) => r.AssetTag ?? "" },
  { label: "Customer QR", value: (r) => r.CustomerQR ?? "" },
  { label: "NFC UID", value: (r) => r.NFC_UID ?? "" },
  { label: "Month", align: "center", value: (r) => r.Month ?? "" },
  { label: "Age (Days)", align: "center", value: (r) => r.AgeDays ?? "" },
];

export const buildUnloadingPendingExcel = (rows, generatedAt) =>
  buildSectionsExcel({
    title: "Unloading Pending Report",
    subtitle: `FG label printed since 1 Aug 2026, not yet unloaded · Generated ${generatedAt.toLocaleString()}`,
    blocks: [
      {
        type: "table",
        heading: `Pending Units (${rows.length})`,
        columns: EXCEL_COLUMNS,
        rows,
      },
    ],
  });
