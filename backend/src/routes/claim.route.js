import { Router } from "express";
import {
    getMyClaims,
    createClaim,
    cancelClaim,
    pickupClaim,
    deliverClaim,
    resolveClaimChange,
    confirmReturn,
    resetPickupCode,
    reportNotDelivered,
    rerouteOptions,
    returnWithCode,
    trackClaim,
} from "../controllers/claim.controller.js";
import { allowRoles } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { schemas } from "../validators/index.js";

const router = Router();
const volunteer = allowRoles("volunteer");

router.route("/mine").get(volunteer, getMyClaims);
router.route("/").post(volunteer, validate(schemas.createClaim), createClaim);
router.route("/:claimId/cancel").post(volunteer, cancelClaim);
router.route("/:claimId/pickup").post(volunteer, validate(schemas.pickup), pickupClaim);
router.route("/:claimId/deliver").post(volunteer, validate(schemas.deliver), deliverClaim);
router.route("/:claimId/resolve").post(volunteer, validate(schemas.resolve), resolveClaimChange);
router.route("/:claimId/reroute-options").get(volunteer, rerouteOptions);
router.route("/:claimId/return").post(volunteer, validate(schemas.deliver), returnWithCode);
router.route("/:claimId/confirm-return").post(allowRoles("provider"), confirmReturn);
router.route("/:claimId/reset-pickup-code").post(allowRoles("provider"), resetPickupCode);
router.route("/:claimId/not-delivered").post(allowRoles("shelter", "provider"), reportNotDelivered);
router.route("/:claimId/track").get(trackClaim);

export default router;
