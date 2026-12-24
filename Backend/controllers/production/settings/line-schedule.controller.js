/**
 * Production line shift & break schedule — CRUD (pool3 / ProductionLineSchedule).
 *
 * Each row is one clock window for one assembly line in one stage: either a working
 * Shift (e.g. "Shift 1" 08:00–20:00) or a Break (lunch, dinner, tea...).
 * The Line Hourly Report uses these to work out each line's available
 * production time, so UPH = count / (time passed in shifts − breaks).
 */
import sql from "mssql";
import { tryCatch } from "../../../utils/try-catch.js";
import { AppError } from "../../../utils/app-error.js";

export const PRODUCTION_LINES = ["Freezer", "Chocolate", "Visi Cooler", "SUS"];
// Stage key (same as the Line Hourly Report tabs) -> lines that run in it
const STAGE_LINES = {
  final_line: PRODUCTION_LINES,
  final_loading: PRODUCTION_LINES,
  post_Foaming: PRODUCTION_LINES,
  Foaming: ["Freezer"],
};
const ENTRY_TYPES = ["Shift", "Break"];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const SELECT = `
  SELECT Id AS id, Stage AS stage, LineName AS lineName, EntryType AS entryType, Name AS name,
         StartTime AS startTime, EndTime AS endTime, Status AS status,
         UpdatedBy AS updatedBy, UpdatedAt AS updatedAt
  FROM ProductionLineSchedule`;

const validate = (body) => {
  const stage = String(body.stage ?? "").trim();
  const lineName = String(body.lineName ?? "").trim();
  const entryType = String(body.entryType ?? "").trim();
  const name = String(body.name ?? "").trim();
  const startTime = String(body.startTime ?? "").trim();
  const endTime = String(body.endTime ?? "").trim();
  const status = body.status === undefined ? true : !!body.status;

  if (!Object.hasOwn(STAGE_LINES, stage)) throw new AppError("Invalid stage.", 400);
  if (!STAGE_LINES[stage].includes(lineName))
    throw new AppError("Invalid line for this stage.", 400);
  if (!ENTRY_TYPES.includes(entryType)) throw new AppError("Type must be Shift or Break.", 400);
  if (!name || name.length > 100) throw new AppError("Name is required (max 100 chars).", 400);
  if (!HHMM.test(startTime) || !HHMM.test(endTime))
    throw new AppError("Times must be HH:MM (24-hour).", 400);
  if (startTime === endTime) throw new AppError("Start and end time cannot be the same.", 400);

  return { stage, lineName, entryType, name, startTime, endTime, status };
};

const bindRow = (req, row) =>
  global.pool3
    .request()
    .input("stage", sql.NVarChar(20), row.stage)
    .input("lineName", sql.NVarChar(50), row.lineName)
    .input("entryType", sql.NVarChar(10), row.entryType)
    .input("name", sql.NVarChar(100), row.name)
    .input("startTime", sql.NVarChar(5), row.startTime)
    .input("endTime", sql.NVarChar(5), row.endTime)
    .input("status", sql.Bit, row.status)
    .input("updatedBy", sql.NVarChar(100), String(req.user?.name || req.user?.usercode || "").slice(0, 100) || null);

export const getLineSchedule = tryCatch(async (req, res) => {
  const result = await global.pool3
    .request()
    .query(`${SELECT} ORDER BY Stage, LineName, EntryType DESC, StartTime`);
  res.json({ success: true, data: result.recordset, lines: PRODUCTION_LINES });
});

export const createLineSchedule = tryCatch(async (req, res) => {
  const row = validate(req.body || {});
  const result = await bindRow(req, row).query(`
    INSERT INTO ProductionLineSchedule (Stage, LineName, EntryType, Name, StartTime, EndTime, Status, UpdatedBy, UpdatedAt)
    OUTPUT INSERTED.Id AS id
    VALUES (@stage, @lineName, @entryType, @name, @startTime, @endTime, @status, @updatedBy, GETDATE())`);
  res.status(201).json({ success: true, data: { id: result.recordset[0].id, ...row } });
});

export const updateLineSchedule = tryCatch(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) throw new AppError("Invalid id.", 400);
  const row = validate(req.body || {});
  const result = await bindRow(req, row)
    .input("id", sql.Int, id)
    .query(`
      UPDATE ProductionLineSchedule
      SET Stage = @stage, LineName = @lineName, EntryType = @entryType, Name = @name, StartTime = @startTime,
          EndTime = @endTime, Status = @status, UpdatedBy = @updatedBy, UpdatedAt = GETDATE()
      WHERE Id = @id`);
  if (!result.rowsAffected[0]) throw new AppError("Entry not found.", 404);
  res.json({ success: true, data: { id, ...row } });
});

export const deleteLineSchedule = tryCatch(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) throw new AppError("Invalid id.", 400);
  const result = await global.pool3
    .request()
    .input("id", sql.Int, id)
    .query(`DELETE FROM ProductionLineSchedule WHERE Id = @id`);
  if (!result.rowsAffected[0]) throw new AppError("Entry not found.", 404);
  res.json({ success: true });
});
