import sql from "mssql";
import { dbConfig1 } from "../../../config/db.config.js";
import { tryCatch } from "../../../utils/try-catch.js";
import { AppError } from "../../../utils/app-error.js";
import { convertToIST } from "../../../utils/convert-to-ist.js";

// Freezer NFC report: inner/outer NFC flow (cabinet_nfc_verification) plus the
// older single-NFC flow ("MAC/NFC" in MaterialBarcode.Serial2).
// Rule checks (duplicate FG / MAC / NFC / foaming) run over all data; only the
// final rows are limited to FG labels printed between @startTime and @endTime.
// The older single-NFC flow's duplicate check always starts at 1 Nov 2026
// (fixed), so a card/NFC reused before the selected range is still caught.
const FREEZER_NFC_QUERY = `
SET NOCOUNT ON;
IF OBJECT_ID('tempdb..#fpuid') IS NOT NULL DROP TABLE #fpuid;
IF OBJECT_ID('tempdb..#mball') IS NOT NULL DROP TABLE #mball;
IF OBJECT_ID('tempdb..#fpmb')  IS NOT NULL DROP TABLE #fpmb;
IF OBJECT_ID('tempdb..#fp')    IS NOT NULL DROP TABLE #fp;
IF OBJECT_ID('tempdb..#badfg') IS NOT NULL DROP TABLE #badfg;
IF OBJECT_ID('tempdb..#cfg')   IS NOT NULL DROP TABLE #cfg;
IF OBJECT_ID('tempdb..#old')   IS NOT NULL DROP TABLE #old;
IF OBJECT_ID('tempdb..#res')   IS NOT NULL DROP TABLE #res;
IF OBJECT_ID('tempdb..#ps')    IS NOT NULL DROP TABLE #ps;
IF OBJECT_ID('tempdb..#fl')    IS NOT NULL DROP TABLE #fl;
IF OBJECT_ID('tempdb..#act')   IS NOT NULL DROP TABLE #act;
IF OBJECT_ID('tempdb..#r2')    IS NOT NULL DROP TABLE #r2;
IF OBJECT_ID('tempdb..#ok')    IS NOT NULL DROP TABLE #ok;

-- Step 1: card MACs used in Freezer Pre and Post (inner/outer flow)
SELECT DISTINCT u.mac AS card_uid
INTO #fpuid
FROM dbo.cabinet_nfc_verification v WITH (NOLOCK)
CROSS APPLY (VALUES (v.inner_nfc_mac), (v.outer_nfc_mac)) u(mac)
WHERE v.area IN ('FREEZER_POST', 'FREEZER_PRE')
  AND u.mac IS NOT NULL AND u.mac <> N'';
CREATE CLUSTERED INDEX IX_fpuid ON #fpuid (card_uid);

-- Step 2: every MaterialBarcode row that holds "MAC/NFC" in Serial2
SELECT mb.BarcodeNo,
       LEFT(mb.Serial2, CHARINDEX('/', mb.Serial2) - 1)          AS card_uid,
       SUBSTRING(mb.Serial2, CHARINDEX('/', mb.Serial2) + 1, 200) AS nfc_serial,
       mb.Serial, mb.VSerial, mb.Material, mb.CreatedOn
INTO #mball
FROM dbo.MaterialBarcode mb WITH (NOLOCK)
WHERE mb.Serial2 LIKE N'%:%/%';
CREATE CLUSTERED INDEX IX_mball ON #mball (card_uid);

SELECT card_uid, Serial, Material
INTO #fpmb
FROM (
    SELECT m.card_uid, m.Serial, m.Material,
           ROW_NUMBER() OVER (PARTITION BY m.card_uid ORDER BY m.nfc_serial, m.Serial) AS rn
    FROM #mball m
    WHERE EXISTS (SELECT 1 FROM #fpuid u WHERE u.card_uid = m.card_uid)
) t
WHERE rn = 1;
CREATE CLUSTERED INDEX IX_fpmb ON #fpmb (card_uid);

-- Step 3: every inner/outer scan with its FG; MAC 1 = smaller MAC, MAC 2 = larger
SELECT
    v.id, v.area, v.foaming_barcode, v.inner_ncf, v.outer_nfc,
    v.validation_status, v.created_at,
    CASE WHEN v.inner_nfc_mac <= v.outer_nfc_mac THEN v.inner_nfc_mac ELSE v.outer_nfc_mac END AS mac1,
    CASE WHEN v.inner_nfc_mac <= v.outer_nfc_mac THEN v.outer_nfc_mac ELSE v.inner_nfc_mac END AS mac2,
    i.Serial AS inner_fg, o.Serial AS outer_fg,
    COALESCE(i.Serial, o.Serial) AS fg_serial,
    md.Name AS model_name, mt.MatCode AS material_code, mt.Name AS material_name
INTO #fp
FROM dbo.cabinet_nfc_verification v WITH (NOLOCK)
LEFT JOIN #fpmb i ON i.card_uid = v.inner_nfc_mac
LEFT JOIN #fpmb o ON o.card_uid = v.outer_nfc_mac
LEFT JOIN dbo.Material mt ON mt.MatCode   = COALESCE(i.Material, o.Material)
LEFT JOIN dbo.Model    md ON md.ModelCode = mt.Model
WHERE v.area IN ('FREEZER_POST', 'FREEZER_PRE');

-- Step 4a: inner/outer FGs that break a rule
;WITH all_mac AS (
    SELECT mac1 AS mac, fg_serial FROM #fp WHERE fg_serial IS NOT NULL
    UNION ALL
    SELECT mac2, fg_serial FROM #fp WHERE fg_serial IS NOT NULL
),
bad_card AS (SELECT mac FROM all_mac GROUP BY mac HAVING COUNT(DISTINCT fg_serial) > 1)
SELECT DISTINCT fg_serial
INTO #badfg
FROM (
    SELECT a.fg_serial FROM all_mac a JOIN bad_card b ON b.mac = a.mac
    UNION ALL
    SELECT fg_serial FROM all_mac GROUP BY fg_serial HAVING COUNT(DISTINCT mac) <> 2
    UNION ALL
    SELECT fg_serial FROM #fp WHERE fg_serial IS NOT NULL
    GROUP BY fg_serial HAVING COUNT(DISTINCT inner_ncf) > 1
    UNION ALL
    SELECT fg_serial FROM #fp WHERE fg_serial IS NOT NULL AND foaming_barcode IS NOT NULL
    GROUP BY fg_serial HAVING COUNT(DISTINCT foaming_barcode) > 1
) x;
CREATE CLUSTERED INDEX IX_badfg ON #badfg (fg_serial);

-- Step 4b: clean inner/outer rows, one per FG (Post preferred, else Pre)
;WITH clean AS (
    SELECT f.* FROM #fp f
    WHERE f.fg_serial IS NOT NULL
      AND f.mac1 IS NOT NULL AND f.mac2 IS NOT NULL AND f.mac1 <> f.mac2
      AND f.inner_ncf = f.outer_nfc
      AND (f.inner_fg IS NULL OR f.outer_fg IS NULL OR f.inner_fg = f.outer_fg)
      AND NOT EXISTS (SELECT 1 FROM #badfg b WHERE b.fg_serial = f.fg_serial)
      AND (f.foaming_barcode IS NULL
           OR SUBSTRING(f.foaming_barcode, 2, 5) =
              CASE WHEN LEFT(f.fg_serial, 1) = 'S' THEN SUBSTRING(f.fg_serial, 2, 5)
                   ELSE LEFT(f.fg_serial, 5) END)
      AND f.model_name LIKE 'F%'
),
pick AS (
    SELECT c.*,
           ROW_NUMBER() OVER (PARTITION BY c.fg_serial
                              ORDER BY CASE WHEN c.area = 'FREEZER_POST' THEN 0 ELSE 1 END,
                                       c.created_at DESC, c.id DESC) AS rn
    FROM clean c
),
seen AS (SELECT fg_serial, MAX(foaming_barcode) AS foaming_barcode FROM clean GROUP BY fg_serial)
SELECT p.*, s.foaming_barcode AS nfc_foaming
INTO #cfg
FROM pick p JOIN seen s ON s.fg_serial = p.fg_serial
WHERE p.rn = 1;
CREATE CLUSTERED INDEX IX_cfg ON #cfg (fg_serial);

-- Step 4c: older single-NFC FGs from MaterialBarcode, from 1 Nov (fixed cutoff)
;WITH c AS (
    SELECT m.*, md.Name AS model_name, mt.MatCode AS material_code, mt.Name AS material_name
    FROM #mball m
    JOIN dbo.Material mt ON mt.MatCode = m.Material
    LEFT JOIN dbo.Model md ON md.ModelCode = mt.Model
    WHERE m.CreatedOn >= '2026-11-01'
      AND m.Serial IS NOT NULL AND m.Serial <> N''
      AND md.Name LIKE 'F%'
      AND NOT EXISTS (SELECT 1 FROM #fpuid u WHERE u.card_uid = m.card_uid)
      AND NOT EXISTS (SELECT 1 FROM #fp f WHERE f.fg_serial = m.Serial)
      AND NOT EXISTS (SELECT 1 FROM #fp f WHERE f.inner_ncf = m.nfc_serial
                                             OR f.outer_nfc = m.nfc_serial)
),
bad AS (
    SELECT Serial FROM c GROUP BY Serial
    HAVING COUNT(DISTINCT card_uid) > 1 OR COUNT(DISTINCT nfc_serial) > 1
    UNION
    SELECT c.Serial FROM c JOIN (SELECT card_uid FROM c GROUP BY card_uid
                                 HAVING COUNT(DISTINCT Serial) > 1) b ON b.card_uid = c.card_uid
    UNION
    SELECT c.Serial FROM c JOIN (SELECT nfc_serial FROM c GROUP BY nfc_serial
                                 HAVING COUNT(DISTINCT Serial) > 1) b ON b.nfc_serial = c.nfc_serial
),
p AS (
    SELECT c.*, ROW_NUMBER() OVER (PARTITION BY c.Serial ORDER BY c.CreatedOn DESC, c.BarcodeNo DESC) AS rn
    FROM c WHERE NOT EXISTS (SELECT 1 FROM bad b WHERE b.Serial = c.Serial)
)
SELECT Serial AS fg_serial, model_name, material_code, material_name,
       nfc_serial, card_uid AS mac1, CreatedOn AS label_on, VSerial AS asset_tag
INTO #old
FROM p WHERE rn = 1;
CREATE CLUSTERED INDEX IX_old ON #old (fg_serial);

-- Step 4d: both flows together
SELECT c.fg_serial, c.material_name, c.nfc_foaming AS foaming, c.inner_ncf AS nfc_serial,
       c.mac1, c.mac2, fg.CreatedOn AS label_on, fg.VSerial AS asset_tag,
       CAST('Inner + Outer NFC' AS varchar(20)) AS nfc_type
INTO #res
FROM #cfg c
OUTER APPLY (SELECT TOP 1 mb.CreatedOn, mb.VSerial
             FROM dbo.MaterialBarcode mb WITH (NOLOCK, FORCESEEK)
             WHERE mb.Serial = c.fg_serial
             ORDER BY mb.CreatedOn DESC) fg
UNION ALL
SELECT o.fg_serial, o.material_name, NULL, o.nfc_serial,
       o.mac1, NULL, o.label_on, o.asset_tag, 'Single NFC'
FROM #old o;
CREATE CLUSTERED INDEX IX_res ON #res (fg_serial);

-- Step 5a: PSNo per FG
SELECT r.fg_serial, ps.PSNo
INTO #ps
FROM #res r
OUTER APPLY (SELECT TOP 1 l.PSNo FROM dbo.ProcessStageLabel l WITH (NOLOCK, FORCESEEK)
             WHERE l.BarcodeNo = r.fg_serial) ps;
CREATE CLUSTERED INDEX IX_ps ON #ps (fg_serial);

-- Step 5b: foaming label per PSNo (the reliable foaming number)
SELECT p.PSNo, fl.BarcodeNo
INTO #fl
FROM (SELECT DISTINCT PSNo FROM #ps WHERE PSNo IS NOT NULL) p
CROSS APPLY (SELECT TOP 1 l.BarcodeNo FROM dbo.ProcessStageLabel l WITH (NOLOCK, FORCESEEK)
             WHERE l.PSNo = p.PSNo AND l.BarcodeNo LIKE 'F%'
             ORDER BY l.ProcessCode) fl;
CREATE CLUSTERED INDEX IX_fl ON #fl (PSNo);

-- Step 5c: latest activity per PSNo
SELECT p.PSNo, la.ActivityOn
INTO #act
FROM (SELECT DISTINCT PSNo FROM #ps WHERE PSNo IS NOT NULL) p
CROSS APPLY (SELECT TOP 1 a.ActivityOn
             FROM dbo.ProcessActivity a WITH (NOLOCK, FORCESEEK)
             WHERE a.PSNo = p.PSNo
             ORDER BY a.ROWID DESC) la;
CREATE CLUSTERED INDEX IX_act ON #act (PSNo);

-- Step 5d: final foaming number = stage label first, NFC scan only if no stage label
SELECT r.*,
       COALESCE(fl.BarcodeNo, r.foaming) AS foam,
       CASE WHEN r.foaming IS NOT NULL AND fl.BarcodeNo IS NOT NULL
             AND r.foaming <> fl.BarcodeNo THEN r.foaming END AS foam_scan_wrong,
       a.ActivityOn,
       CASE WHEN r.label_on BETWEEN @startTime AND @endTime THEN 1 ELSE 0 END AS in_range
INTO #r2
FROM #res r
LEFT JOIN #ps  ps ON ps.fg_serial = r.fg_serial
LEFT JOIN #fl  fl ON fl.PSNo = ps.PSNo
LEFT JOIN #act a  ON a.PSNo  = ps.PSNo;

-- Step 5e: a foaming barcode must belong to only one FG (checked over all data)
SELECT r.*
INTO #ok
FROM #r2 r
WHERE r.foam IS NULL
   OR r.foam NOT IN (SELECT foam FROM #r2 WHERE foam IS NOT NULL
                     GROUP BY foam HAVING COUNT(DISTINCT fg_serial) > 1);

-- Result set 1: report rows in the selected range
SELECT
    r.fg_serial       AS FG_Serial,
    r.asset_tag       AS Asset_Tag_No,
    r.material_name   AS Material_Name,
    r.foam            AS Foaming_Barcode,
    r.nfc_serial      AS NFC_Serial,
    r.mac1            AS MAC_1,
    r.mac2            AS MAC_2,
    r.ActivityOn      AS Last_Activity_On,
    r.nfc_type        AS NFC_Type
FROM #ok r
WHERE r.in_range = 1
ORDER BY r.fg_serial;

-- Result set 2: rule check for the selected range (first four should be 0)
;WITH ok AS (SELECT * FROM #ok WHERE in_range = 1),
m AS (SELECT mac1 AS mac FROM ok WHERE mac1 IS NOT NULL
      UNION ALL SELECT mac2 FROM ok WHERE mac2 IS NOT NULL)
SELECT
    (SELECT COUNT(*) - COUNT(DISTINCT fg_serial)  FROM ok) AS DupFG,
    (SELECT COUNT(*) - COUNT(DISTINCT nfc_serial) FROM ok) AS DupNFC,
    (SELECT COUNT(*) - COUNT(DISTINCT mac)        FROM m)  AS DupMAC,
    (SELECT COUNT(foam) - COUNT(DISTINCT foam)    FROM ok) AS DupFoaming,
    (SELECT COUNT(*) FROM #r2 WHERE in_range = 1) - (SELECT COUNT(*) FROM ok) AS DroppedDupFoaming,
    (SELECT COUNT(*) FROM ok WHERE nfc_type = 'Single NFC')        AS SingleNFC,
    (SELECT COUNT(*) FROM ok WHERE nfc_type = 'Inner + Outer NFC') AS InnerOuterNFC,
    (SELECT COUNT(*) FROM ok)                              AS TotalFG;

DROP TABLE #fpuid; DROP TABLE #mball; DROP TABLE #fpmb; DROP TABLE #fp;
DROP TABLE #badfg; DROP TABLE #cfg;   DROP TABLE #old;  DROP TABLE #res;
DROP TABLE #ps;    DROP TABLE #fl;    DROP TABLE #act;  DROP TABLE #r2;  DROP TABLE #ok;
`;

export const getFreezerNfcReport = tryCatch(async (req, res) => {
  const { startDate, endDate } = req.query;

  if (!startDate || !endDate) {
    throw new AppError(
      "Missing required query parameters: startDate and endDate",
      400,
    );
  }

  // Heavy query (full MaterialBarcode pass) — own pool with a longer timeout.
  const pool = await new sql.ConnectionPool({
    ...dbConfig1,
    requestTimeout: 300_000,
  }).connect();

  try {
    const result = await pool
      .request()
      .input("startTime", sql.DateTime, convertToIST(startDate))
      .input("endTime", sql.DateTime, convertToIST(endDate))
      .query(FREEZER_NFC_QUERY);

    const [rows = [], checks = []] = result.recordsets;

    res.status(200).json({
      success: true,
      message: "Freezer NFC Report data retrieved successfully",
      data: rows,
      totalCount: rows.length,
      ruleCheck: checks[0] ?? null,
    });
  } catch (error) {
    throw new AppError(
      `Failed to fetch Freezer NFC Report data: ${error.message}`,
      500,
    );
  } finally {
    await pool.close();
  }
});
