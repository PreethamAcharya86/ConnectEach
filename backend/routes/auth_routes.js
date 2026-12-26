import { Router } from "express";
import {
  listSessions,
  logoutAllDevices,
  logoutCurrentSession,
  refreshSession,
  revokeSingleSession,
} from "../controllers/authSession.js";

const router = Router();

router.route("/auth/refresh").post(refreshSession);
router.route("/auth/sessions").get(listSessions);
router.route("/auth/sessions/:sessionId").delete(revokeSingleSession);
router.route("/auth/logout").post(logoutCurrentSession);
router.route("/auth/logout-all").post(logoutAllDevices);

export default router;
