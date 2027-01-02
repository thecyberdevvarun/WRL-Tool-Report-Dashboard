// Mobile Pass stickers on any barcode printer of Garuda's printer list, sent the same way as the FG and foaming
// labels (services/label-print.service.js): to the printer's IP, or to its Windows driver on this server.
import net from "node:net";
import sql from "mssql";
import { dbConfig3 } from "../../config/db.config.js";
import { tryCatch } from "../../utils/try-catch.js";
import { AppError } from "../../utils/app-error.js";
import { query } from "../../utils/garuda-db.js";
import { sendJob } from "../../services/label-print.service.js";

const MAX_PRINT = 100;
const WIDTH = 591; // 50 mm at 300 dpi, as the production labels

// Without ^, ~ and control characters, so a name cannot hold printer commands.
const clean = (v, max) =>
  String(v ?? "")
    .replace(/[^\x20-\x7E]|[\^~]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

const line = (x, y, width, height, align, value, lines = 1) =>
  `^FO${x},${y}^A0N,${height},${height}^FB${width},${lines},0,${align}^FD${value}^FS`;
const qr = (x, y, size, code) => `^FO${x},${y}^BQN,2,${size}^FDMA,${code}^FS`;

const textOf = (p) => ({
  code: clean(p.PassCode, 40),
  user: clean(p.UserCode, 20),
  until: p.ValidTo
    ? `Valid to ${p.ValidTo.toISOString().slice(0, 10).split("-").reverse().join("-")}`
    : "No end date",
});

// QR on top, text below
const stacked = (qrSize, top, textTop) => (p) => {
  const t = textOf(p);
  const x = Math.round((WIDTH - 21 * qrSize) / 2);
  return [
    qr(x, top, qrSize, t.code),
    line(0, textTop, WIDTH, 32, "C", clean(p.UserName, 32)),
    line(0, textTop + 44, WIDTH, 30, "C", t.code),
    line(0, textTop + 86, WIDTH, 28, "C", `${t.user}   ${t.until}`),
  ];
};

const LABELS = {
  "50x25": {
    length: 295,
    fields: (p) => {
      const t = textOf(p);
      return [
        qr(25, 45, 9, t.code),
        line(235, 40, 340, 30, "L", clean(p.UserName, 34), 2),
        line(235, 115, 340, 30, "L", t.user),
        line(235, 160, 340, 28, "L", t.code),
        line(235, 205, 340, 28, "L", t.until),
      ];
    },
  },
  "50x40": { length: 472, fields: stacked(12, 25, 305) },
  "50x50": { length: 591, fields: stacked(16, 35, 405) },
};

/** One pass as ZPL. Width and length are set each time, so the label printed before does not matter. */
export const buildPassLabel = (pass, size) =>
  [
    `^XA^CI0^PW${WIDTH}^LL${LABELS[size].length}^LH0,0^LS0`,
    ...LABELS[size].fields(pass),
    "^PQ1^XZ",
  ].join("\n");

/** Active printers that can be reached: a real IP, or a Windows driver other than a PDF file. */
const activePrinters = async () => {
  const rows = await query(
    "select RowID, Name, IP, Driver from BarcodePrinter where Status=1 order by Name",
  );
  return rows
    .map((r) => ({
      id: Number(r.RowID),
      name: String(r.Name ?? "").trim(),
      IP: String(r.IP ?? "").trim(),
      driver: String(r.Driver ?? "").trim(),
    }))
    .filter((p) =>
      p.IP && p.IP !== "0"
        ? net.isIPv4(p.IP)
        : p.driver && !/pdf/i.test(p.driver),
    );
};

// GET /mobile-pass/printers
export const listPassPrinters = tryCatch(async (req, res) => {
  const printers = await activePrinters();
  res.json({
    success: true,
    data: printers.map((p) => ({ id: p.id, name: p.name, address: p.IP })),
  });
});

// POST /mobile-pass/print { ids, printer, size }: one job for all, as the printers drop jobs sent back to back
export const printPasses = tryCatch(async (req, res) => {
  const { ids, printer, size } = req.body ?? {};
  const list = Array.isArray(ids) ? [...new Set(ids)] : [];
  if (!list.length || !list.every((id) => Number.isInteger(id) && id > 0))
    throw new AppError("Select at least one pass to print.", 400);
  if (list.length > MAX_PRINT)
    throw new AppError(`Print at most ${MAX_PRINT} stickers at a time.`, 400);
  if (!Object.hasOwn(LABELS, String(size)))
    throw new AppError("Select the sticker size.", 400);
  const target = (await activePrinters()).find((p) => p.id === Number(printer));
  if (!target) throw new AppError("Select a printer.", 400);

  const pool =
    global.pool3 || (await new sql.ConnectionPool(dbConfig3).connect());
  const { recordset } = await pool
    .request()
    .input("ids", sql.NVarChar(sql.MAX), JSON.stringify(list)).query(`
      SELECT Id, UserCode, UserName, PassCode, ValidTo FROM dbo.gatepass
      WHERE Id IN (SELECT CAST(value AS INT) FROM OPENJSON(@ids))
        AND Status = 'Active'
        AND (ValidTo IS NULL OR ValidTo >= CAST(GETDATE() AS DATE))
    `);
  const found = new Map(recordset.map((p) => [p.Id, p]));
  if (found.size !== list.length)
    throw new AppError(
      "A selected pass is no longer active. Refresh and try again.",
      409,
    );

  try {
    await sendJob(
      list.map((id) => buildPassLabel(found.get(id), size)).join("\n"),
      target,
    );
  } catch (error) {
    throw new AppError(error.message, 502);
  }
  res.json({
    success: true,
    message: `${list.length} ${list.length === 1 ? "sticker" : "stickers"} sent to ${target.name}.`,
  });
});
