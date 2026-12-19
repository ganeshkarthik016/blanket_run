import { Bundle } from "../models/bundle.model.js";
import { StockMovement } from "../models/stockMovement.model.js";
import { Claim } from "../models/claim.model.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { apiError } from "../utils/apiError.js";
import { apiResponse } from "../utils/apiResponse.js";
import { addStock, adjustStock } from "../services/stock.service.js";

const getMyBundles = asyncHandler(async (req, res) => {
    const bundles = await Bundle.find({ providerId: req.user.userId }, { sort: "desc" });

    return res.status(200).json(new apiResponse(200, bundles, "Bundles fetched"));
});

const addBundle = asyncHandler(async (req, res) => {
    const { itemType, category, qty } = req.body;

    const bundle = await addStock(req.user.userId, { itemType, category, qty });

    return res.status(201).json(new apiResponse(201, bundle, "Stock added"));
});

const adjustBundle = asyncHandler(async (req, res) => {
    const { bundleId } = req.params;
    const { qty, reason } = req.body;

    const bundle = await adjustStock(req.user.userId, bundleId, qty, reason);

    return res.status(200).json(new apiResponse(200, bundle, "Stock adjusted"));
});

const getBundleHistory = asyncHandler(async (req, res) => {
    const { bundleId } = req.params;

    const bundle = await Bundle.findById(bundleId);
    if (!bundle || bundle.providerId !== req.user.userId) {
        throw new apiError(404, "Bundle not found", "NOT_FOUND");
    }

    const movements = await StockMovement.find({ bundleId });

    return res.status(200).json(new apiResponse(200, { bundle, movements }, "History fetched"));
});

const getBundleClaims = asyncHandler(async (req, res) => {
    const { bundleId } = req.params;

    const bundle = await Bundle.findById(bundleId);
    if (!bundle || bundle.providerId !== req.user.userId) {
        throw new apiError(404, "Bundle not found", "NOT_FOUND");
    }

    const claims = await Claim.find({ bundleId }, { sort: "desc" });

    // The collection point sees each trip's pickup code to read to the volunteer
    return res.status(200).json(new apiResponse(200, claims.map((claim) => claim.view("provider")), "Claims fetched"));
});

export { getMyBundles, addBundle, adjustBundle, getBundleHistory, getBundleClaims };