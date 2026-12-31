import express from "express";
import { authenticate } from "../middlewares/auth.js";
import { requireRoles } from "../middlewares/role-guard.js";
import {
  getDispatchCategoryModelCount,
  getDispatchCategorySummary,
  getDispatchModelCount,
  getDispatchModelSummary,
  getDispatchVehicleSummary,
  getDispatchVehicleUPH,
} from "../controllers/logistics/performance-report.controller.js";
import {
  getFgDispatch,
  getFgUnloading,
  getQuickFgDispatch,
  getQuickFgUnloading,
} from "../controllers/logistics/report.controller.js";
import { getDispatchMasterBySession } from "../controllers/logistics/fg-casting.controller.js";
import { sendMaterialGateEntryAlertEmail } from "../controllers/logistics/gate-entry.controller.js";
import { getDispatchErrorLog } from "../controllers/logistics/error-log.controller.js";
import {
  fetchDispatchErrorSerials,
  removeDispatchErrorSerials,
} from "../controllers/logistics/remove-dispatch-error.controller.js";
import { getFGDispatchReport } from "../controllers/logistics/fg-dispatch-report.controller.js";
import { getUnloadingPending } from "../controllers/logistics/unloading-pending.controller.js";

const router = express.Router();

// Logistics scan module — restricted to the Logistic role (+ Super Admin)
const canScan = requireRoles("logistic", "super admin");

// -----------------> Performance Report Routes
router.get("/vehicle-uph", authenticate, getDispatchVehicleUPH);
router.get("/vehicle-summary", authenticate, getDispatchVehicleSummary);
router.get("/model-count", authenticate, getDispatchModelCount);
router.get("/model-summary", authenticate, getDispatchModelSummary);
router.get(
  "/category-model-count",
  authenticate,
  getDispatchCategoryModelCount,
);
router.get("/category-summary", authenticate, getDispatchCategorySummary);

// -----------------> Dispatch Report Routes
router.get("/fg-unloading", authenticate, getFgUnloading);
router.get("/fg-dispatch", authenticate, getFgDispatch);
router.get("/quick-fg-unloading", authenticate, getQuickFgUnloading);
router.get("/quick-fg-dispatch", authenticate, getQuickFgDispatch);

// -----------------> FG Casting Routes
router.get("/fg-casting", authenticate, getDispatchMasterBySession);

// -----------------> Gate Entry Routes
router.post(
  "/material-gate-entry",
  authenticate,
  sendMaterialGateEntryAlertEmail,
);

router.get("/fg-dispatch-report", authenticate, getFGDispatchReport);
router.get("/unloading-pending", authenticate, getUnloadingPending);

// -----------------> Error Log Routes
router.get("/error-log", authenticate, getDispatchErrorLog);

// -----------------> Remove Dispatch Error Serials
router.post("/fetch-error-serials", authenticate, fetchDispatchErrorSerials);
router.post("/remove-error-serials", authenticate, removeDispatchErrorSerials);

export default router;
