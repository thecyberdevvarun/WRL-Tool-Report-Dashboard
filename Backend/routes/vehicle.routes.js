import { Router } from "express";
import { authenticate } from "../middlewares/auth.js";
import * as vehicle from "../controllers/vehicle-management/vehicle.controller.js";

// Mount like the visitor routes: app.use("/<api-prefix>/vehicle", router)
const router = Router();
router.use(authenticate);

router.get("/report", vehicle.downloadReport);
router.get("/overview", vehicle.getOverview);
router.get("/lookup", vehicle.lookupVehicle);
router.get("/dashboard", vehicle.getDashboard);
router.get("/history/:type", vehicle.getHistory);
router.get("/:type", vehicle.getEntries);
router.post("/:type", vehicle.saveEntry);
router.put("/:type/:id", vehicle.saveEntry);
router.patch("/:type/:id/out", vehicle.vehicleOut);

export default router;
