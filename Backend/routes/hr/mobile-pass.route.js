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

const router = express.Router();

router.get("/verify/:code", authenticate, verifyMobilePass);
router.get("/search-user", authenticate, searchMobilePassUser);
router.get("/list", authenticate, listMobilePasses);
router.post("/register", authenticate, registerMobilePass);
router.put("/:id/revoke", authenticate, revokeMobilePass);
router.post("/:id/print", authenticate, printMobilePass);
router.get("/:id", authenticate, getMobilePassById);

export default router;