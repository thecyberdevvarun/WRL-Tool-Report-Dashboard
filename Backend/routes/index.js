import { Router } from "express";
import authRoutes from "./auth.route.js";
import commonRoutes from "./common.route.js";
import dashboardRoute from "./display.route.js";
import productionPlaningRoutes from "./planing.route.js";
import productionRoutes from "./production.route.js";
import qualityRoutes from "./quality/quality.route.js";
import estReportRoutes from "./quality/est-report.route.js";
import gasChargingReportRoutes from "./quality/gas-charging-report.route.js";
import visionReportRoute from "./quality/vision-camera-report.route.js";
import logisticsRoute from "./logistics.route.js";
import factoryOsRoute from "./iot/factory-os.route.js";
import partProcessRoute from "./iot/part-process.route.js";
import masterConfigRoute from "./iot/master-config.route.js";
import visitorRoutes from "./visitor.route.js";
import vehicleRoutes from "./vehicle.routes.js";
import mobilepassRoute from "./hr/mobile-pass.route.js";
import gatepassRoute from "./hr/gate-pass.route.js";
import attendanceRoute from "./hr/attendance.route.js";
import complianceRoute from "./compliance.route.js";
import auditReport from "./audit-report.route.js";
import chemicalRoute from "./chemical.route.js";
import readingRoute from "./utility/reading.route.js";
import energyMeterRoute from "./utility/energy-meter.route.js";
import mailManagementRoute from "./mail-management.route.js";
import settingsRoute from "./settings.route.js";
import permissionRoutes from "./permission.route.js";

const routers = Router();

routers.use("/auth", authRoutes);
routers.use("/shared", commonRoutes);
routers.use("/dashboard", dashboardRoute);
routers.use("/planing", productionPlaningRoutes);
routers.use("/prod", productionRoutes);
// Quality
routers.use("/quality", qualityRoutes);
routers.use("/est-report", estReportRoutes);
routers.use("/gas-charging", gasChargingReportRoutes);
// Vision Camera
routers.use("/vision-report", visionReportRoute);
// Logistics
routers.use("/dispatch", logisticsRoute);
// IOT
routers.use("/master-config", masterConfigRoute);
routers.use("/factory-os", factoryOsRoute);
routers.use("/part-process", partProcessRoute);
// Visitor Management
routers.use("/visitor", visitorRoutes);
// HR
routers.use("/mobile-pass", mobilepassRoute);
routers.use("/gatepass", gatepassRoute);
routers.use("/attendance", attendanceRoute);
//Vehicle Management
routers.use("/vehicle", vehicleRoutes);
// Calibration Management
routers.use("/compliance", complianceRoute);
// Audit Report
routers.use("/audit-report", auditReport);
// Chemical
routers.use("/chemical", chemicalRoute);
// Utility
routers.use("/reading", readingRoute);
routers.use("/energy-meters", energyMeterRoute);
// Mail Management
routers.use("/mail-management", mailManagementRoute);
// Settings
routers.use("/permission", permissionRoutes);
routers.use("/settings", settingsRoute);

export default routers;
