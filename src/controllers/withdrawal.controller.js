const withdrawalService = require("../services/withdrawal.service");
const asyncHandler = require("../utils/asyncHandler");
const ApiResponse = require("../utils/ApiResponse");
const { ROLES } = require("../config/constants");

// WithdrawalController

const initiateWithdrawal = asyncHandler(async (req, res) => {
  const userId =
    req.user.role === ROLES.ADMIN && req.body.userId
      ? req.body.userId
      : req.user.userId;

  const withdrawal = await withdrawalService.initiateWithdrawal({
    ...req.body,
    userId,
  });
  return new ApiResponse(
    201,
    "Withdrawal initiated successfully",
    withdrawal,
  ).send(res);
});

// List withdrawals for :userId. Route-level requireSelfOrAdmin already
// guarantees the caller is either that user or an admin.
const listWithdrawals = asyncHandler(async (req, res) => {
  const withdrawals = await withdrawalService.listWithdrawals(
    req.params.userId,
  );
  return new ApiResponse(
    200,
    "Withdrawals fetched successfully",
    withdrawals,
  ).send(res);
});

// ADMIN ONLY (enforced at the route level): update a withdrawal's status.
// Transitioning to cancelled/rejected/failed automatically credits the
// amount back to the user (failed payout recovery).
const updateWithdrawalStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  const result = await withdrawalService.updateWithdrawalStatus(
    req.params.id,
    status,
  );
  return new ApiResponse(200, `Withdrawal marked as '${status}'`, result).send(
    res,
  );
});

module.exports = {
  initiateWithdrawal,
  listWithdrawals,
  updateWithdrawalStatus,
};
