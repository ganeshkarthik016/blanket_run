import { Router } from "express";
import { resetNeedCode, getMyNeeds, postNeed, updateNeed, cancelNeed, getNeedClaims } from "../controllers/need.controller.js";
import { allowRoles } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { schemas } from "../validators/index.js";

const router = Router();

router.use(allowRoles("shelter"));

router.route("/mine").get(getMyNeeds);
router.route("/").post(validate(schemas.createNeed), postNeed);
router.route("/:needId").patch(validate(schemas.updateNeed), updateNeed);
router.route("/:needId").delete(cancelNeed);
router.post("/:needId/reset-code", resetNeedCode);
router.route("/:needId/claims").get(getNeedClaims);

export default router;