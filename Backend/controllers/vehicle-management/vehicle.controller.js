import sql from "mssql";
import ExcelJS from "exceljs";
import { dbConfig3 } from "../../config/db.config.js";
import { tryCatch } from "../../utils/try-catch.js";
import { AppError } from "../../utils/app-error.js";

const NOW = "CAST(SWITCHOFFSET(SYSUTCDATETIME(), '+05:30') AS DATETIME)";

// "Column:Label:type" (t=text, n=number, d=date, dt=date+time). Add a field here and in schema.sql.
const parse = (list) =>
  list.split("|").map((f) => {
    const [key, label, type = "t"] = f.split(":");
    return { key, label, type };
  });
const DOCS =
  "LicenceNo:Licence No|PucDate:PUC Date / BS6|InsuranceDate:Insurance Date:d";
const DRIVER = "DriverName:Driver Name|MobileNo:Mobile No";

const REGISTERS = {
  loading: {
    table: "VehicleLoading",
    title: "Loading",
    autoSr: true,
    fields: parse(
      `VehicleNo:Vehicle No|TransportName:Transport Name|Destination:Destination|${DRIVER}|${DOCS}|LoadingStart:Loading Start:dt|LoadingEnd:Loading End:dt|EwayBillTime:E-way Bill Time:dt|Remarks:Remarks`,
    ),
  },
  unloading: {
    table: "VehicleUnloading",
    title: "Unloading",
    autoSr: true,
    fields: parse(
      `VehicleNo:Vehicle No|PartyName:Party Name|Material:Material|${DRIVER}|${DOCS}|Remarks:Remarks`,
    ),
  },
  scrap: {
    table: "VehicleScrap",
    title: "Scrap",
    autoSr: true,
    fields: parse(
      `VehicleNo:Vehicle No|OutwardNo:Outward No|PartyName:Party Name|${DRIVER}|${DOCS}|SlipNo:Weight Slip No|MaterialCode:Material Code|MaterialName:Material Name|TareWeight:Tare Weight (Kg):n|GrossWeight:Gross Weight (Kg):n|SecurityPerson:Security Person|StaffPerson:Staff Person|InvoiceNo:Invoice No|InvoiceDate:Invoice Date:d|InvoiceQty:Quantity In Invoice|Remarks:Remarks`,
    ),
  },
};

const getRegister = (type) => {
  if (!Object.hasOwn(REGISTERS, type))
    throw new AppError("Unknown register", 404);
  return REGISTERS[type];
};

const withPool = async (work) => {
  const pool = await new sql.ConnectionPool(dbConfig3).connect();
  try {
    return await work(pool);
  } finally {
    await pool.close();
  }
};

// datetime-local has no zone: "Z" stores exactly the time the watchman typed
const toValue = (v, type) => {
  if (v === undefined || v === null || v === "") return null;
  if (type === "n") return Number(v);
  if (type === "d") return new Date(v);
  if (type === "dt") return new Date(`${v.slice(0, 16)}Z`);
  return String(v).trim();
};
const SQL_TYPE = {
  t: sql.NVarChar(500),
  n: sql.Decimal(12, 2),
  d: sql.Date,
  dt: sql.DateTime,
};

const bind = (request, fields, body) => {
  fields.forEach((f) =>
    request.input(f.key, SQL_TYPE[f.type], toValue(body[f.key], f.type)),
  );
  return request;
};

// That day's entries + vehicles that left that day + vehicles still inside
const fetchRows = (pool, table, from, to) =>
  pool
    .request()
    .input("from", sql.Date, from)
    .input("to", sql.Date, to)
    .query(
      `
    SELECT * FROM ${table}
    WHERE CAST(InTime AS DATE) BETWEEN @from AND @to OR CAST(OutTime AS DATE) BETWEEN @from AND @to
       OR (OutTime IS NULL AND CAST(InTime AS DATE) <= @to)
    ORDER BY InTime DESC, Id DESC`,
    )
    .then((r) => r.recordset);

export const getEntries = tryCatch(async (req, res) => {
  const { table, fields, autoSr } = getRegister(req.params.type);
  const { inside, date, from = date, to = date } = req.query;
  if (!inside && (!from || !to))
    throw new AppError("date (or from and to) is required", 400);
  // inside=1: only vehicles that have not gone out yet, whatever day they came in
  const data = await withPool((pool) =>
    inside
      ? pool
          .request()
          .query(
            `SELECT * FROM ${table} WHERE OutTime IS NULL ORDER BY InTime DESC, Id DESC`,
          )
          .then((r) => r.recordset)
      : fetchRows(pool, table, from, to),
  );
  res
    .status(200)
    .json({
      success: true,
      message: "Entries fetched",
      fields,
      autoSr: !!autoSr,
      data,
    });
});

export const saveEntry = tryCatch(async (req, res) => {
  const { table, fields, autoSr } = getRegister(req.params.type);
  const { id } = req.params;
  if (!req.body.VehicleNo?.trim())
    throw new AppError("Vehicle No is required", 400);
  const keys = fields.map((f) => f.key);
  const stamps = table === "VehicleScrap" ? ["Tare", "Gross"] : [];

  const result = await withPool((pool) => {
    const request = bind(pool.request(), fields, req.body);
    if (id) {
      const set = [
        ...keys.map((k) => `${k} = @${k}`),
        ...stamps.map(
          (s) =>
            `${s}Time = CASE WHEN @${s}Weight IS NULL THEN NULL ELSE COALESCE(${s}Time, ${NOW}) END`,
        ),
      ];
      return request
        .input("id", sql.Int, id)
        .query(
          `UPDATE ${table} SET ${set.join(", ")} WHERE Id = @id AND OutTime IS NULL`,
        );
    }
    request.input("InTime", sql.DateTime, toValue(req.body.InTime, "dt"));
    const cols = ["InTime", ...keys, ...stamps.map((s) => `${s}Time`)];
    const vals = [
      `COALESCE(@InTime, ${NOW})`,
      ...keys.map((k) => `@${k}`),
      ...stamps.map((s) => `CASE WHEN @${s}Weight IS NOT NULL THEN ${NOW} END`),
    ];
    if (autoSr) {
      // Sr No counts 1, 2, 3... through the month and starts again at 1 on the 1st of the next month
      const at = `COALESCE(@InTime, ${NOW})`;
      const monthStart = `DATEFROMPARTS(YEAR(${at}), MONTH(${at}), 1)`;
      cols.push("SrNo");
      vals.push(`(SELECT COALESCE(MAX(SrNo), 0) + 1 FROM ${table} WITH (UPDLOCK, HOLDLOCK)
        WHERE InTime >= ${monthStart} AND InTime < DATEADD(MONTH, 1, ${monthStart}))`);
    }
    return request.query(
      `INSERT INTO ${table} (${cols}) OUTPUT inserted.Id, inserted.InTime VALUES (${vals})`,
    );
  });

  if (!result.rowsAffected[0])
    throw new AppError("Entry not found or the vehicle is already out", 404);
  const added = result.recordset?.[0];
  res.status(id ? 200 : 201).json({
    success: true,
    message: id ? "Entry updated" : "Vehicle entry saved",
    data: added ? { id: added.Id, inTime: added.InTime } : null,
  });
});

// Strict Out: closes only the open lines of ONE visit (same vehicle + same In time). Other visits are never touched.
export const vehicleOut = tryCatch(async (req, res) => {
  const { table } = getRegister(req.params.type);
  const vehicleNo = String(req.body?.vehicleNo || "")
    .trim()
    .toUpperCase();
  if (!vehicleNo)
    throw new AppError("Vehicle number is required to mark a vehicle out", 400);
  const result = await withPool((pool) =>
    pool
      .request()
      .input("id", sql.Int, req.params.id)
      .input("v", sql.NVarChar(20), vehicleNo).query(`
      UPDATE ${table} SET OutTime = ${NOW}
      WHERE OutTime IS NULL AND VehicleNo = @v
        AND CONVERT(VARCHAR(16), InTime, 120) =
          (SELECT CONVERT(VARCHAR(16), InTime, 120) FROM ${table} WHERE Id = @id AND VehicleNo = @v)`),
  );
  if (!result.rowsAffected[0])
    throw new AppError(
      "Nothing marked out: the vehicle is already out or the entry does not match this vehicle",
      409,
    );
  res.status(200).json({ success: true, message: "Vehicle marked out" });
});

const buildReport = (from, to) =>
  withPool(async (pool) => {
    const book = new ExcelJS.Workbook();
    const summary = book.addWorksheet("Summary");
    summary.columns = [
      { key: "reg", header: "Register", width: 16 },
      { key: "vin", header: "Vehicles In", width: 14 },
      { key: "vout", header: "Vehicles Out", width: 14 },
      { key: "inside", header: "Still Inside", width: 14 },
      { key: "lines", header: "Material Lines", width: 16 },
    ];
    summary.getRow(1).font = { bold: true };
    for (const { table, title, fields, autoSr } of Object.values(REGISTERS)) {
      const sheet = book.addWorksheet(title);
      const time = (key, header) => ({
        key,
        header,
        width: 18,
        style: { numFmt: "dd-mm-yyyy hh:mm" },
      });
      sheet.columns = [
        ...(autoSr ? [{ key: "SrNo", header: "Sr No", width: 8 }] : []),
        time("InTime", "In Time"),
        time("OutTime", "Out Time"),
        ...fields.map((f) =>
          f.type === "dt"
            ? time(f.key, f.label)
            : {
                key: f.key,
                header: f.label,
                width: 18,
                style: f.type === "d" ? { numFmt: "dd-mm-yyyy" } : {},
              },
        ),
        ...(title === "Scrap"
          ? [
              time("TareTime", "Tare Time"),
              time("GrossTime", "Gross Time"),
              { key: "NetWeight", header: "Net Weight (Kg)", width: 16 },
            ]
          : []),
      ];
      sheet.getRow(1).font = { bold: true };
      sheet.addRows(
        await pool
          .request()
          .input("from", sql.Date, from)
          .input("to", sql.Date, to)
          .query(
            `SELECT * FROM ${table} WHERE CAST(InTime AS DATE) BETWEEN @from AND @to ORDER BY InTime, Id`,
          )
          .then((r) => r.recordset),
      );
      const K = "VehicleNo + '|' + CONVERT(VARCHAR(16), InTime, 120)";
      const t = (
        await pool
          .request()
          .input("from", sql.Date, from)
          .input("to", sql.Date, to).query(`SELECT COUNT(DISTINCT ${K}) AS vin,
      COUNT(DISTINCT CASE WHEN OutTime IS NOT NULL THEN ${K} END) AS vout, COUNT(*) AS lines
      FROM ${table} WHERE CAST(InTime AS DATE) BETWEEN @from AND @to`)
      ).recordset[0];
      summary.addRow({
        reg: title,
        vin: t.vin,
        vout: t.vout,
        inside: t.vin - t.vout,
        lines: t.lines,
      });
    }
    return book.xlsx.writeBuffer();
  });

export const downloadReport = tryCatch(async (req, res) => {
  const { from, to } = req.query;
  if (!from || !to) throw new AppError("from and to dates are required", 400);
  const file = await buildReport(from, to);
  res
    .attachment(
      `Vehicle_Report_${from === to ? from : `${from}_to_${to}`}.xlsx`,
    )
    .send(Buffer.from(file));
});

const PARTY = {
  loading: "TransportName",
  unloading: "PartyName",
  scrap: "PartyName",
};

// Dashboard + In/Out screen: counts for the day and every vehicle currently inside
export const getOverview = tryCatch(async (req, res) => {
  if (!req.query.date) throw new AppError("date is required", 400);
  const data = await withPool(async (pool) => {
    const result = { stats: {}, inside: [] };
    for (const [type, { table }] of Object.entries(REGISTERS)) {
      const counts = await pool.request().input("d", sql.Date, req.query.date)
        .query(`SELECT
        (SELECT COUNT(DISTINCT VehicleNo) FROM ${table} WHERE CAST(InTime AS DATE) = @d) AS inCount,
        (SELECT COUNT(DISTINCT VehicleNo) FROM ${table} WHERE CAST(OutTime AS DATE) = @d) AS outCount`);
      const open = await pool.request()
        .query(`SELECT MIN(Id) AS Id, VehicleNo, MIN(InTime) AS InTime,
        MAX(DriverName) AS DriverName, MAX(MobileNo) AS MobileNo, MAX(${PARTY[type]}) AS Party,
        MAX(PucDate) AS PucDate, MAX(InsuranceDate) AS InsuranceDate
        FROM ${table} WHERE OutTime IS NULL GROUP BY VehicleNo, CONVERT(VARCHAR(16), InTime, 120) ORDER BY MIN(InTime) DESC, MIN(Id) DESC`);
      result.stats[type] = {
        ...counts.recordset[0],
        inside: open.recordset.length,
      };
      result.inside.push(...open.recordset.map((r) => ({ ...r, type })));
    }
    return result;
  });
  res.status(200).json({ success: true, message: "Overview fetched", ...data });
});

export const getHistory = tryCatch(async (req, res) => {
  const { table, fields, autoSr } = getRegister(req.params.type);
  const { from, to, search = "", page = 1 } = req.query;
  if (!from || !to) throw new AppError("from and to dates are required", 400);
  const offset = (Math.max(Number(page) || 1, 1) - 1) * 50;
  const { recordset } = await withPool((pool) =>
    pool
      .request()
      .input("from", sql.Date, from)
      .input("to", sql.Date, to)
      .input("q", sql.NVarChar(100), `%${search}%`)
      .input("offset", sql.Int, offset)
      .query(`SELECT *, COUNT(*) OVER() AS Total FROM ${table}
        ${historyWhere(req.params.type, req.query.shift)}
        ORDER BY InTime DESC, Id DESC OFFSET @offset ROWS FETCH NEXT 50 ROWS ONLY`),
  );
  res
    .status(200)
    .json({
      success: true,
      message: "History fetched",
      fields,
      autoSr: !!autoSr,
      total: recordset[0]?.Total ?? 0,
      data: recordset,
    });
});

// Dashboard totals for a date range: daily trend, arrivals by hour, top parties
export const getDashboard = tryCatch(async (req, res) => {
  const { from, to } = req.query;
  if (!from || !to) throw new AppError("from and to dates are required", 400);
  const data = await withPool(async (pool) => {
    const result = {};
    for (const [type, { table }] of Object.entries(REGISTERS)) {
      const q = (text) =>
        pool
          .request()
          .input("from", sql.Date, from)
          .input("to", sql.Date, to)
          .query(text)
          .then((r) => r.recordset);
      const range = "CAST(InTime AS DATE) BETWEEN @from AND @to";
      // One vehicle visit = same vehicle + same In time (minute). Several material lines = ONE vehicle.
      const V = "VehicleNo, CONVERT(VARCHAR(16), InTime, 120)";
      const lineCols =
        type === "scrap"
          ? ", SUM(NetWeight) AS NetWeight"
          : type === "loading"
            ? `, SUM(CASE WHEN LoadingEnd > LoadingStart THEN DATEDIFF(MINUTE, LoadingStart, LoadingEnd) END) AS LoadMin,
          SUM(CASE WHEN LoadingEnd > LoadingStart THEN 1 ELSE 0 END) AS LoadCount`
            : "";
      const outCols =
        type === "scrap"
          ? ", SUM(NetWeight) AS NetWeight"
          : type === "loading"
            ? ", SUM(LoadMin) AS LoadMin, SUM(LoadCount) AS LoadCount"
            : "";
      const visits = `SELECT MIN(InTime) AS InTime, CASE WHEN COUNT(OutTime) = COUNT(*) THEN MAX(OutTime) END AS OutTime${lineCols}
        FROM ${table} WHERE ${range} GROUP BY ${V}`;
      result[type] = {
        daily:
          await q(`SELECT CAST(InTime AS DATE) AS Dt, COUNT(*) AS Entries, COUNT(*) AS VehiclesIn, COUNT(OutTime) AS VehiclesOut,
          COUNT(OutTime) AS Completed, SUM(CASE WHEN OutTime IS NOT NULL THEN DATEDIFF(MINUTE, InTime, OutTime) END) AS Minutes${outCols}
          FROM (${visits}) v GROUP BY CAST(InTime AS DATE) ORDER BY Dt`),
        hourly: await q(
          `SELECT DATEPART(HOUR, InTime) AS Hr, COUNT(*) AS N FROM (${visits}) v GROUP BY DATEPART(HOUR, InTime)`,
        ),
        parties:
          await q(`SELECT TOP 5 Name, COUNT(*) AS N FROM (SELECT MAX(${PARTY[type]}) AS Name FROM ${table}
          WHERE ${range} AND ${PARTY[type]} <> '' GROUP BY ${V}) v GROUP BY Name ORDER BY COUNT(*) DESC`),
        // the vehicle list under the charts: one row per vehicle visit in the selected dates
        visits:
          await q(`SELECT TOP 500 MIN(Id) AS Id, VehicleNo, MIN(InTime) AS InTime,
          CASE WHEN COUNT(OutTime) = COUNT(*) THEN MAX(OutTime) END AS OutTime, MAX(DriverName) AS DriverName,
          MAX(MobileNo) AS MobileNo, MAX(${PARTY[type]}) AS Party, MAX(PucDate) AS PucDate,
          MAX(InsuranceDate) AS InsuranceDate, COUNT(*) AS Lines
          FROM ${table} WHERE ${range} GROUP BY ${V} ORDER BY MIN(InTime) DESC, MIN(Id) DESC`),
      };
    }
    return result;
  });
  res.status(200).json({ success: true, message: "Dashboard fetched", data });
});

// Last known details of a vehicle, used to pre-fill the entry form
const SHARED = [
  "DriverName",
  "MobileNo",
  "LicenceNo",
  "PucDate",
  "InsuranceDate",
];
export const lookupVehicle = tryCatch(async (req, res) => {
  const { type, vehicleNo } = req.query;
  const own = getRegister(type);
  if (!vehicleNo?.trim()) throw new AppError("vehicleNo is required", 400);
  const wanted = own.fields
    .map((f) => f.key)
    .filter((k) => [...SHARED, "PartyName", "TransportName"].includes(k));
  const data = await withPool(async (pool) => {
    const found = {};
    // this register first (also gives party / transport), then the other registers for driver and documents
    for (const reg of [
      own,
      ...Object.values(REGISTERS).filter((r) => r !== own),
    ]) {
      const cols = (
        reg === own ? wanted : wanted.filter((k) => SHARED.includes(k))
      ).filter((k) => reg.fields.some((f) => f.key === k) && !found[k]);
      if (!cols.length) continue;
      const row = (
        await pool
          .request()
          .input("v", sql.NVarChar(20), vehicleNo.trim())
          .query(
            `SELECT TOP 1 ${cols.join(", ")} FROM ${reg.table} WHERE VehicleNo = @v ORDER BY InTime DESC, Id DESC`,
          )
      ).recordset[0];
      cols.forEach((k) => {
        if (row?.[k]) found[k] = row[k];
      });
    }
    return found;
  });
  res
    .status(200)
    .json({ success: true, message: "Vehicle details fetched", data });
});

// ---------- Shift-wise history ----------
// Working day = 08:00 to 08:00. Day shift 08:00-20:00, Night shift 20:00-08:00 (belongs to the day it started).
const SHIFTS = {
  day: "AND DATEPART(HOUR, InTime) BETWEEN 8 AND 19",
  night: "AND (DATEPART(HOUR, InTime) >= 20 OR DATEPART(HOUR, InTime) < 8)",
};
const historyWhere = (
  type,
  shift,
) => `WHERE InTime >= DATEADD(HOUR, 8, CAST(@from AS DATETIME))
  AND InTime < DATEADD(HOUR, 8, DATEADD(DAY, 1, CAST(@to AS DATETIME)))
  AND (VehicleNo LIKE @q OR DriverName LIKE @q OR CAST(SrNo AS NVARCHAR(20)) LIKE @q OR ${PARTY[type]} LIKE @q)
  ${Object.hasOwn(SHIFTS, shift) ? SHIFTS[shift] : ""}`;

const shiftOf = (inTime) => {
  const d = new Date(inTime),
    h = d.getUTCHours();
  if (h < 8) d.setUTCDate(d.getUTCDate() - 1);
  return {
    date: d.toISOString().slice(0, 10),
    name: h >= 8 && h < 20 ? "Day" : "Night",
  };
};

export const exportHistory = tryCatch(async (req, res) => {
  const { table, title, fields, autoSr } = getRegister(req.params.type);
  const { from, to, search = "", shift } = req.query;
  if (!from || !to) throw new AppError("from and to dates are required", 400);
  const { recordset } = await withPool((pool) =>
    pool
      .request()
      .input("from", sql.Date, from)
      .input("to", sql.Date, to)
      .input("q", sql.NVarChar(100), `%${search}%`)
      .query(
        `SELECT * FROM ${table} ${historyWhere(req.params.type, shift)} ORDER BY InTime, Id`,
      ),
  );

  const book = new ExcelJS.Workbook();
  const summary = book.addWorksheet("Shift Summary");
  summary.columns = [
    { key: "date", header: "Shift Date", width: 14 },
    { key: "name", header: "Shift", width: 10 },
    { key: "vehicles", header: "Vehicles", width: 12 },
    { key: "lines", header: "Entries", width: 12 },
  ];
  summary.getRow(1).font = { bold: true };

  const time = (key, header) => ({
    key,
    header,
    width: 18,
    style: { numFmt: "dd-mm-yyyy hh:mm" },
  });
  const sheet = book.addWorksheet(title);
  sheet.columns = [
    { key: "ShiftDate", header: "Shift Date", width: 12 },
    { key: "ShiftName", header: "Shift", width: 9 },
    ...(autoSr ? [{ key: "SrNo", header: "Sr No", width: 8 }] : []),
    time("InTime", "In Time"),
    time("OutTime", "Out Time"),
    ...fields.map((f) =>
      f.type === "dt"
        ? time(f.key, f.label)
        : {
            key: f.key,
            header: f.label,
            width: 18,
            style: f.type === "d" ? { numFmt: "dd-mm-yyyy" } : {},
          },
    ),
    ...(title === "Scrap"
      ? [
          time("TareTime", "Tare Time"),
          time("GrossTime", "Gross Time"),
          { key: "NetWeight", header: "Net Weight (Kg)", width: 16 },
        ]
      : []),
  ];
  sheet.getRow(1).font = { bold: true };

  const groups = new Map(); // one line per shift: vehicles are counted once even with several materials
  recordset.forEach((r) => {
    const s = shiftOf(r.InTime);
    sheet.addRow({ ...r, ShiftDate: s.date, ShiftName: s.name });
    const g = groups.get(`${s.date}|${s.name}`) || {
      ...s,
      visits: new Set(),
      lines: 0,
    };
    g.visits.add(
      `${r.VehicleNo}|${String(r.InTime.toISOString()).slice(0, 16)}`,
    );
    g.lines += 1;
    groups.set(`${s.date}|${s.name}`, g);
  });
  [...groups.values()].forEach((g) =>
    summary.addRow({
      date: g.date,
      name: g.name,
      vehicles: g.visits.size,
      lines: g.lines,
    }),
  );

  const file = await book.xlsx.writeBuffer();
  res
    .attachment(
      `Vehicle_${title}_History_${from}_to_${to}${Object.hasOwn(SHIFTS, shift) ? `_${shift}` : ""}.xlsx`,
    )
    .send(Buffer.from(file));
});
