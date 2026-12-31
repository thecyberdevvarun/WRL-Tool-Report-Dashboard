import sql from "mssql";
import { randomUUID } from "crypto";

import { dbConfig3, dbConfig4 } from "../../config/db.config.js";
import { tryCatch } from "../../utils/try-catch.js";
import { AppError } from "../../utils/app-error.js";

// Mobile Pass records: DB_NAME3
const getPool = async () => {
  if (global.pool3) return global.pool3;
  return new sql.ConnectionPool(dbConfig3).connect();
};

// Existing CLMS user directory: DB_NAME4
const getUserPool = async () => {
  if (global.pool4) return global.pool4;
  return new sql.ConnectionPool(dbConfig4).connect();
};

const getLoggedInUser = (user) => user?.name || "System";

const generatePassCode = () => {
  const year = new Date().getFullYear();
  const unique = randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase();

  return `MP-${year}-${unique}`;
};

const PASS_COLUMNS = `
  Id AS id,
  UserCode AS userCode,
  UserName AS userName,
  DeptName AS deptName,
  SubDeptName AS subDeptName,
  Category AS category,
  Shift AS shift,
  DeptHeadName AS deptHeadName,
  DeptHeadConfirmedAt AS deptHeadConfirmedAt,
  DeptHeadRemarks AS deptHeadRemarks,
  MobileBrand AS mobileBrand,
  MobileModel AS mobileModel,
  MobileLast4 AS mobileLast4,
  PassCode AS passCode,
  BarcodeValue AS barcodeValue,
  CASE
    WHEN Status = 'Active'
      AND ValidTo IS NOT NULL
      AND ValidTo < CAST(GETDATE() AS DATE)
    THEN 'Expired'
    ELSE Status
  END AS status,
  ValidFrom AS validFrom,
  ValidTo AS validTo,
  RegisteredBy AS registeredBy,
  CreatedAt AS createdAt,
  RevokedBy AS revokedBy,
  RevokedAt AS revokedAt,
  RevokeReason AS revokeReason,
  UpdatedAt AS updatedAt
`;

// -----------------------------------------------------------------------------
// GET /mobile-pass/search-user?q=
// Search existing CLMS users and return their current department information.
// -----------------------------------------------------------------------------

export const searchMobilePassUser = tryCatch(async (req, res) => {
  const q = (req.query.q || "").trim();

  if (q.length < 2) {
    return res.json({ success: true, data: [] });
  }

  const pool = await getUserPool();

  const result = await pool.request().input("q", sql.NVarChar(100), `${q}%`)
    .query(`
      SELECT TOP 20
        n.IDCardNo AS userCode,
        n.Name AS userName,
        n.Phone1 AS contactNo,
        bu.Name AS deptName,
        d.Name AS subDeptName
      FROM Name AS n
      LEFT JOIN BadgeDetail AS bd
        ON bd.NameCode = n.Code
      LEFT JOIN BusinessUnit AS bu
        ON bu.Code = bd.BusinessUnit
      LEFT JOIN Division AS d
        ON d.Code = bd.Division
      WHERE
        n.IDCardNo LIKE @q
        OR n.Name LIKE @q
      ORDER BY bd.ValidFromDate DESC, n.IDCardNo
    `);

  res.json({
    success: true,
    data: result.recordset,
  });
});

// -----------------------------------------------------------------------------
// GET /mobile-pass/list
// Dashboard list with optional search and status filter.
// -----------------------------------------------------------------------------

export const listMobilePasses = tryCatch(async (req, res) => {
  const q = (req.query.q || "").trim();
  const status = (req.query.status || "All").trim();

  const allowedStatuses = ["All", "Active", "Revoked", "Expired"];

  if (!allowedStatuses.includes(status)) {
    throw new AppError("Invalid Mobile Pass status.", 400);
  }

  const pool = await getPool();

  // Update expired passes in the same table.
  await pool.request().query(`
    UPDATE dbo.gatepass
    SET Status = 'Expired',
        UpdatedAt = GETDATE()
    WHERE Status = 'Active'
      AND ValidTo IS NOT NULL
      AND ValidTo < CAST(GETDATE() AS DATE)
  `);

  const result = await pool
    .request()
    .input("q", sql.NVarChar(200), `%${q}%`)
    .input("status", sql.NVarChar(20), status).query(`
      SELECT ${PASS_COLUMNS}
      FROM dbo.gatepass
      WHERE
        (
          @q = '%%'
          OR UserCode LIKE @q
          OR UserName LIKE @q
          OR PassCode LIKE @q
          OR DeptName LIKE @q
        )
        AND (@status = 'All' OR Status = @status)
      ORDER BY CreatedAt DESC
    `);

  res.json({
    success: true,
    data: result.recordset,
  });
});

// -----------------------------------------------------------------------------
// POST /mobile-pass/register
// EHS registers one user and one mobile phone.
// -----------------------------------------------------------------------------

export const registerMobilePass = tryCatch(async (req, res) => {
  const {
    userCode,
    userName,
    deptName,
    subDeptName,
    category,
    shift,
    deptHeadName,
    deptHeadConfirmedAt,
    deptHeadRemarks,
    mobileBrand,
    mobileModel,
    mobileLast4,
    validFrom,
    validTo,
  } = req.body;

  if (
    !userCode?.trim() ||
    !userName?.trim() ||
    !deptName?.trim() ||
    !deptHeadName?.trim()
  ) {
    throw new AppError(
      "User code, user name, department and Department Head name are required.",
      400,
    );
  }

  if (!deptHeadConfirmedAt || Number.isNaN(Date.parse(deptHeadConfirmedAt))) {
    throw new AppError(
      "Valid Department Head confirmation date is required.",
      400,
    );
  }

  const startDate = validFrom || new Date().toISOString().slice(0, 10);
  const endDate = validTo || null;

  if (endDate && Number.isNaN(Date.parse(endDate))) {
    throw new AppError("Invalid pass expiry date.", 400);
  }

  if (endDate && endDate < startDate) {
    throw new AppError(
      "Expiry date cannot be before the valid-from date.",
      400,
    );
  }

  const last4 = mobileLast4?.trim() || null;

  if (last4 && !/^\d{4}$/.test(last4)) {
    throw new AppError(
      "Mobile last four digits must contain exactly four digits.",
      400,
    );
  }

  const pool = await getPool();
  const transaction = new sql.Transaction(pool);

  const passCode = generatePassCode();
  const barcodeValue = passCode;

  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

  try {
    // First expire any old active pass for this user.
    await new sql.Request(transaction).input(
      "userCode",
      sql.NVarChar(50),
      userCode.trim(),
    ).query(`
        UPDATE dbo.gatepass
        SET Status = 'Expired',
            UpdatedAt = GETDATE()
        WHERE UserCode = @userCode
          AND Status = 'Active'
          AND ValidTo IS NOT NULL
          AND ValidTo < CAST(GETDATE() AS DATE)
      `);

    // Do not allow two active passes for one user.
    const existing = await new sql.Request(transaction).input(
      "userCode",
      sql.NVarChar(50),
      userCode.trim(),
    ).query(`
        SELECT TOP 1 Id
        FROM dbo.gatepass WITH (UPDLOCK, HOLDLOCK)
        WHERE UserCode = @userCode
          AND Status = 'Active'
      `);

    if (existing.recordset.length) {
      throw new AppError("This user already has an active Mobile Pass.", 409);
    }

    const result = await new sql.Request(transaction)
      .input("userCode", sql.NVarChar(50), userCode.trim())
      .input("userName", sql.NVarChar(200), userName.trim())
      .input("deptName", sql.NVarChar(200), deptName.trim())
      .input("subDeptName", sql.NVarChar(200), subDeptName?.trim() || null)
      .input("category", sql.NVarChar(100), category?.trim() || null)
      .input("shift", sql.NVarChar(50), shift?.trim() || null)
      .input("deptHeadName", sql.NVarChar(200), deptHeadName.trim())
      .input(
        "deptHeadConfirmedAt",
        sql.DateTime2,
        new Date(deptHeadConfirmedAt),
      )
      .input(
        "deptHeadRemarks",
        sql.NVarChar(500),
        deptHeadRemarks?.trim() || null,
      )
      .input("mobileBrand", sql.NVarChar(100), mobileBrand?.trim() || null)
      .input("mobileModel", sql.NVarChar(150), mobileModel?.trim() || null)
      .input("mobileLast4", sql.NVarChar(4), last4)
      .input("passCode", sql.NVarChar(50), passCode)
      .input("barcodeValue", sql.NVarChar(100), barcodeValue)
      .input("validFrom", sql.Date, startDate)
      .input("validTo", sql.Date, endDate)
      .input("registeredBy", sql.NVarChar(200), getLoggedInUser(req.user))
      .query(`
        INSERT INTO dbo.gatepass (
          UserCode,
          UserName,
          DeptName,
          SubDeptName,
          Category,
          Shift,
          DeptHeadName,
          DeptHeadConfirmedAt,
          DeptHeadRemarks,
          MobileBrand,
          MobileModel,
          MobileLast4,
          PassCode,
          BarcodeValue,
          Status,
          ValidFrom,
          ValidTo,
          RegisteredBy
        )
        OUTPUT
          INSERTED.Id AS id,
          INSERTED.UserCode AS userCode,
          INSERTED.UserName AS userName,
          INSERTED.DeptName AS deptName,
          INSERTED.PassCode AS passCode,
          INSERTED.BarcodeValue AS barcodeValue,
          INSERTED.Status AS status,
          INSERTED.ValidFrom AS validFrom,
          INSERTED.ValidTo AS validTo,
          INSERTED.CreatedAt AS createdAt
        VALUES (
          @userCode,
          @userName,
          @deptName,
          @subDeptName,
          @category,
          @shift,
          @deptHeadName,
          @deptHeadConfirmedAt,
          @deptHeadRemarks,
          @mobileBrand,
          @mobileModel,
          @mobileLast4,
          @passCode,
          @barcodeValue,
          'Active',
          @validFrom,
          @validTo,
          @registeredBy
        )
      `);

    await transaction.commit();

    res.status(201).json({
      success: true,
      message: "Mobile Pass registered successfully.",
      data: result.recordset[0],
    });
  } catch (error) {
    await transaction.rollback().catch(() => {});
    throw error;
  }
});

// -----------------------------------------------------------------------------
// GET /mobile-pass/:id
// Get pass details, including the original barcode value for reprinting.
// -----------------------------------------------------------------------------

export const getMobilePassById = tryCatch(async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError("Invalid Mobile Pass ID.", 400);
  }

  const pool = await getPool();

  const result = await pool.request().input("id", sql.Int, id).query(`
      SELECT ${PASS_COLUMNS}
      FROM dbo.gatepass
      WHERE Id = @id
    `);

  if (!result.recordset.length) {
    throw new AppError("Mobile Pass not found.", 404);
  }

  res.json({
    success: true,
    data: result.recordset[0],
  });
});

// -----------------------------------------------------------------------------
// PUT /mobile-pass/:id/revoke
// Revoke pass without deleting the record.
// -----------------------------------------------------------------------------

export const revokeMobilePass = tryCatch(async (req, res) => {
  const id = Number(req.params.id);
  const reason = req.body.reason?.trim();

  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError("Invalid Mobile Pass ID.", 400);
  }

  if (!reason) {
    throw new AppError("Revocation reason is required.", 400);
  }

  const pool = await getPool();

  const result = await pool
    .request()
    .input("id", sql.Int, id)
    .input("revokedBy", sql.NVarChar(200), getLoggedInUser(req.user))
    .input("reason", sql.NVarChar(500), reason).query(`
      UPDATE dbo.gatepass
      SET
        Status = 'Revoked',
        RevokedBy = @revokedBy,
        RevokedAt = GETDATE(),
        RevokeReason = @reason,
        UpdatedAt = GETDATE()
      OUTPUT
        INSERTED.Id AS id,
        INSERTED.UserCode AS userCode,
        INSERTED.UserName AS userName,
        INSERTED.PassCode AS passCode,
        INSERTED.BarcodeValue AS barcodeValue,
        INSERTED.Status AS status,
        INSERTED.RevokedBy AS revokedBy,
        INSERTED.RevokedAt AS revokedAt,
        INSERTED.RevokeReason AS revokeReason
      WHERE Id = @id
        AND Status = 'Active'
    `);

  if (!result.recordset.length) {
    throw new AppError("Active Mobile Pass not found.", 404);
  }

  res.json({
    success: true,
    message: "Mobile Pass revoked successfully.",
    data: result.recordset[0],
  });
});
