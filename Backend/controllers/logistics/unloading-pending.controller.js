import sql from "mssql";
import { dbConfig1 } from "../../config/db.config.js";
import { tryCatch } from "../../utils/try-catch.js";
import { getUnloadingPendingRows } from "../../services/unloading-pending-report.service.js";

export const getUnloadingPending = tryCatch(async (req, res) => {
  const pool = await new sql.ConnectionPool({
    ...dbConfig1,
    requestTimeout: 180_000,
  }).connect();
  try {
    const data = await getUnloadingPendingRows(pool);

    res.status(200).json({
      success: true,
      message: "Unloading Pending report fetched successfully.",
      data,
      totalCount: data.length,
    });
  } finally {
    await pool.close();
  }
});
