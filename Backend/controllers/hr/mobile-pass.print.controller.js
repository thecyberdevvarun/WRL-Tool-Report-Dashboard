// Save in: controllers/hr/
import net from "net";
import sql from "mssql";
import { dbConfig3 } from "../../config/db.config.js";
import { tryCatch } from "../../utils/try-catch.js";
import { AppError } from "../../utils/app-error.js";

const HOST = process.env.SATO_PRINTER_IP;
const PORT = Number(process.env.SATO_PRINTER_PORT || 9100);

const ESC = "\x1B";
const pad = (n) => String(n).padStart(4, "0");
// Remove control characters so data can't inject printer commands
const clean = (v) =>
  String(v ?? "")
    .replace(/[^\x20-\x7E]/g, "")
    .trim();
const text = (v, h, value) =>
  `${ESC}V${pad(v)}${ESC}H${pad(h)}${ESC}L0101${ESC}XM${value}`;

// Layout for a 50 x 50 mm label at 305 dpi (600 x 600 dots)
const buildLabel = (p) => {
  const code = clean(p.PassCode);
  const name = clean(p.UserName);
  return [
    `${ESC}A`,
    `${ESC}V0040${ESC}H0174${ESC}2D30,M,12,1,0${ESC}DN${pad(code.length)},${code}`,
    text(320, 66, code),
    text(370, 50, name.slice(0, 19)),
    text(405, 50, name.slice(19, 38).trim()),
    text(455, 50, clean(p.UserCode)),
    `${ESC}Q1`,
    `${ESC}Z`,
  ].join("");
};

const send = (data) =>
  new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: HOST, port: PORT });
    socket.setTimeout(5000);
    socket.on("connect", () => socket.end(data, "ascii", resolve));
    socket.on("timeout", () => socket.destroy(new Error("Printer timed out")));
    socket.on("error", reject);
  });

export const printMobilePass = tryCatch(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0)
    throw new AppError("Invalid Mobile Pass ID.", 400);
  if (!HOST) throw new AppError("SATO_PRINTER_IP is not set.", 500);

  const pool =
    global.pool3 || (await new sql.ConnectionPool(dbConfig3).connect());
  const result = await pool.request().input("id", sql.Int, id).query(`
    SELECT UserCode, UserName, PassCode FROM dbo.gatepass
    WHERE Id = @id AND Status = 'Active'
      AND (ValidTo IS NULL OR ValidTo >= CAST(GETDATE() AS DATE))
  `);
  if (!result.recordset.length)
    throw new AppError("Active Mobile Pass not found.", 404);

  try {
    await send(buildLabel(result.recordset[0]));
  } catch (error) {
    throw new AppError(`Could not reach the printer: ${error.message}`, 502);
  }

  res.json({ success: true, message: "Sticker sent to printer." });
});
