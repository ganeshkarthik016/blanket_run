import { asyncHandler } from "../utils/asyncHandler.js";
import { apiResponse } from "../utils/apiResponse.js";
import { getStats } from "../services/stats.service.js";

// Public: no login needed
const getImpact = asyncHandler(async (req, res) => {
    const stats = await getStats();

    return res.status(200).json(new apiResponse(200, stats, "Impact fetched"));
});

export { getImpact };