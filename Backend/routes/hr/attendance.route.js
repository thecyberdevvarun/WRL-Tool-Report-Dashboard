import express from "express";
import { authenticate } from "../../middlewares/auth.js";
import { getAttendanceReport } from "../../controllers/hr/attendance.controller.js";

// Mounted at /manpower — kept as the original base path since the restored
// Attendance/Leave frontend pages (Frontend/src/pages/Forms/) already call
// these exact routes verbatim. The Manpower Request feature that used to
// share this base path was removed separately and is not part of this file.
const router = express.Router();

router.get("/attendance", authenticate, getAttendanceReport);

export default router;
