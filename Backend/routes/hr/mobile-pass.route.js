import express from "express";
import { authenticate } from "../../middlewares/auth.js";

import {
  searchMobilePassUser,
  listMobilePasses,
  registerMobilePass,
  getMobilePassById,
  revokeMobilePass,
  verifyMobilePass,
} from "../../controllers/hr/mobile-pass.controller.js";

import { printMobilePass } from "../../controllers/hr/mobile-pass.print.controller.js";
import {
  listPassPrinters,
  printPasses,
} from "../../controllers/hr/mobile-pass.label.controller.js";

const router = express.Router();

router.get("/verify/:code", authenticate, verifyMobilePass);
router.get("/search-user", authenticate, searchMobilePassUser);
router.get("/list", authenticate, listMobilePasses);
router.get("/printers", authenticate, listPassPrinters);
router.post("/print", authenticate, printPasses);
router.post("/register", authenticate, registerMobilePass);
router.put("/:id/revoke", authenticate, revokeMobilePass);
router.post("/:id/print", authenticate, printMobilePass);
router.get("/:id", authenticate, getMobilePassById);

export default router;