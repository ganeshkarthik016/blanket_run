import { Router } from "express";
import { getImpact } from "../controllers/stats.controller.js";

const router = Router();

router.route("/").get(getImpact);

export default router;