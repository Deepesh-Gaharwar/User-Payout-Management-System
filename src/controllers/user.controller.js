const userService = require("../services/user.service");
const asyncHandler = require("../utils/asyncHandler");
const ApiResponse = require("../utils/ApiResponse");

// UserController

// Get a user's profile + current withdrawable balance
const getUser = asyncHandler(async (req, res) => {
  const user = await userService.getUser(req.params.userId);
  return new ApiResponse(200, "User fetched successfully", user).send(res);
});

// Get a user's full transaction ledger (audit trail)
const getLedger = asyncHandler(async (req, res) => {
  const ledger = await userService.getLedger(req.params.userId);
  return new ApiResponse(200, "Ledger fetched successfully", ledger).send(res);
});

// Admin-only: promote/demote a user's role
const updateRole = asyncHandler(async (req, res) => {
  const { role } = req.body;
  const user = await userService.updateRole(req.params.userId, role);
  return new ApiResponse(200, `User role updated to '${role}'`, user).send(res);
});

module.exports = { getUser, getLedger, updateRole };
