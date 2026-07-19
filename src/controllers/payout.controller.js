const payoutService = require("../services/payout.service");
const asyncHandler = require("../utils/asyncHandler");
const ApiResponse = require("../utils/ApiResponse");

// PayoutController
 
const runAdvancePayout = asyncHandler(async (req, res) => {
  const summary = await payoutService.runAdvancePayoutJob();
  return new ApiResponse(200, "Advance payout job completed", summary).send(
    res,
  );
});

module.exports = { runAdvancePayout };
