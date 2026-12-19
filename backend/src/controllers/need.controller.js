import { Need } from "../models/need.model.js";
import { Claim } from "../models/claim.model.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { apiError } from "../utils/apiError.js";
import { apiResponse } from "../utils/apiResponse.js";
import { LIMITS } from "../constants.js";
import { createNeed, changeNeed, resetHandoff } from "../services/stock.service.js";

const getMyNeeds = asyncHandler(async (req, res) => {
    const needs = await Need.find({ shelterId: req.user.userId }, { sort: "desc" });

    for (const need of needs) need.codeLocked = need.codeAttempts >= LIMITS.HANDOFF_ATTEMPTS;
    return res.status(200).json(new apiResponse(200, needs, "Needs fetched"));
});

const postNeed = asyncHandler(async (req, res) => {
    const { itemType, category, qty, urgency } = req.body;

    const need = await createNeed(req.user.userId, { itemType, category, qty, urgency });

    return res.status(201).json(new apiResponse(201, need, "Need posted"));
});

const updateNeed = asyncHandler(async (req, res) => {
    const { needId } = req.params;
    const { qty, urgency } = req.body;

    const need = await changeNeed(req.user.userId, needId, { qty, urgency });

    return res.status(200).json(new apiResponse(200, need, "Need updated"));
});

const cancelNeed = asyncHandler(async (req, res) => {
    const { needId } = req.params;

    const need = await changeNeed(req.user.userId, needId, { qty: 0, cancel: true });

    return res.status(200).json(new apiResponse(200, need, "Need cancelled"));
});

const getNeedClaims = asyncHandler(async (req, res) => {
    const { needId } = req.params;

    const need = await Need.findById(needId);
    if (!need || need.shelterId !== req.user.userId) {
        throw new apiError(404, "Need not found", "NOT_FOUND");
    }

    const claims = await Claim.find({ needId }, { sort: "desc" });

    return res.status(200).json(new apiResponse(200, claims.map((claim) => claim.view("shelter")), "Claims fetched"));
});

const resetNeedCode = asyncHandler(async (req, res) => {
    const result = await resetHandoff(req.user.userId, req.params.needId);
    return res.status(200).json(new apiResponse(200, result, "Handoff code replaced"));
});

export { resetNeedCode, getMyNeeds, postNeed, updateNeed, cancelNeed, getNeedClaims };