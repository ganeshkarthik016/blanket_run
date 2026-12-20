import { Claim } from "../models/claim.model.js";
import { Bundle } from "../models/bundle.model.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { apiResponse } from "../utils/apiResponse.js";
import * as stock from "../services/stock.service.js";
import { trackTrip } from "../services/location.service.js";

// Volunteers never see the pickup code (the collection point reads it to them)
const forVolunteer = (claim) => (claim?.view ? claim.view("volunteer") : claim);

const getMyClaims = asyncHandler(async (req, res) => {
    const claims = await Claim.find({ volunteerId: req.user.userId }, { sort: "desc" });

    // Add what is being carried, so the app can say "5 adult blankets"
    const bundleIds = [...new Set(claims.map((claim) => claim.bundleId))];
    const bundles = await Promise.all(bundleIds.map((bundleId) => Bundle.findById(bundleId)));
    const items = Object.fromEntries(bundles.filter(Boolean).map((b) => [b.bundleId, { itemType: b.itemType, category: b.category }]));

    const result = claims.map((claim) => ({ ...forVolunteer(claim), ...items[claim.bundleId] }));

    return res.status(200).json(new apiResponse(200, result, "Claims fetched"));
});

const createClaim = asyncHandler(async (req, res) => {
    const { bundleId, needId, qty } = req.body;

    const claim = await stock.claim(req.user.userId, bundleId, needId, qty);

    return res.status(201).json(new apiResponse(201, forVolunteer(claim), "Claimed"));
});

const cancelClaim = asyncHandler(async (req, res) => {
    const claim = await stock.cancelClaim(req.user.userId, req.params.claimId);

    return res.status(200).json(new apiResponse(200, forVolunteer(claim), "Claim cancelled"));
});

const pickupClaim = asyncHandler(async (req, res) => {
    const claim = await stock.pickup(req.user.userId, req.params.claimId, req.body.counted, req.body.code);

    return res.status(200).json(new apiResponse(200, forVolunteer(claim), "Picked up"));
});

const deliverClaim = asyncHandler(async (req, res) => {
    const claim = await stock.deliver(req.user.userId, req.params.claimId, req.body.code);

    return res.status(200).json(new apiResponse(200, forVolunteer(claim), "Delivered"));
});

const resolveClaimChange = asyncHandler(async (req, res) => {
    const { choice, targetNeedId } = req.body;

    const result = await stock.resolveChange(req.user.userId, req.params.claimId, choice, targetNeedId);
    const shown = result?.claim ? { claim: forVolunteer(result.claim), child: forVolunteer(result.child) } : result;

    return res.status(200).json(new apiResponse(200, shown, "Change resolved"));
});

const confirmReturn = asyncHandler(async (req, res) => {
    const claim = await stock.confirmReturn(req.user.userId, req.params.claimId);

    return res.status(200).json(new apiResponse(200, claim?.view ? claim.view("provider") : claim, "Return confirmed"));
});

const rerouteOptions = asyncHandler(async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const valid = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && Boolean(req.query.lat) && Boolean(req.query.lng);
    const from = valid ? { lat, lng } : null;
    const options = await stock.rerouteOptions(req.user.userId, req.params.claimId, from);

    return res.status(200).json(new apiResponse(200, options, "Reroute options fetched"));
});

const returnWithCode = asyncHandler(async (req, res) => {
    const claim = await stock.returnWithCode(req.user.userId, req.params.claimId, req.body.code);

    return res.status(200).json(new apiResponse(200, forVolunteer(claim), "Returned"));
});

const resetPickupCode = asyncHandler(async (req, res) => {
    const result = await stock.resetPickupCode(req.user.userId, req.params.claimId);

    return res.status(200).json(new apiResponse(200, result, "Pickup code replaced"));
});

const reportNotDelivered = asyncHandler(async (req, res) => {
    const claim = await stock.reportNotDelivered(req.user.userId, req.user.role, req.params.claimId);

    return res.status(200).json(new apiResponse(200, claim?.view ? claim.view(req.user.role) : claim, "Reported as not delivered"));
});

const trackClaim = asyncHandler(async (req, res) => {
    const trip = await trackTrip(req.user.userId, req.params.claimId, req.user.role);

    return res.status(200).json(new apiResponse(200, trip, "Trip fetched"));
});

export {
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
};
