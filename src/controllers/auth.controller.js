const authService = require('../services/auth.service');
const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');

// AuthController

// Register a new account. Always created with role: 'user' 
const register = asyncHandler(async (req, res) => {
  const user = await authService.register(req.body);
  return new ApiResponse(201, 'Registered successfully', user).send(res);
});

// Log in with userId + password. Returns a short-lived access token
// (Authorization: Bearer <accessToken>) and a long-lived, revocable
// refresh token (used only against POST /auth/refresh).
const login = asyncHandler(async (req, res) => {
  const result = await authService.login(req.body);
  return new ApiResponse(200, 'Login successful', result).send(res);
});

// Exchanges a valid refresh token for a new access + refresh token pair.
// The refresh token used in this call is immediately revoked (rotation) -
// the one returned in the response is the only one that still works.
const refresh = asyncHandler(async (req, res) => {
  const result = await authService.refresh(req.body);
  return new ApiResponse(200, 'Token refreshed successfully', result).send(res);
});

// Logs out of the current session by revoking the supplied refresh
// token. The caller's current access token (if any) still works until it
// naturally expires - it just can't be renewed anymore.
const logout = asyncHandler(async (req, res) => {
  await authService.logout(req.body);
  return new ApiResponse(200, 'Logged out successfully').send(res);
});

// Logs out of ALL sessions/devices by revoking every refresh token
// belonging to the authenticated caller.
const logoutAll = asyncHandler(async (req, res) => {
  await authService.logoutAll(req.user.userId);
  return new ApiResponse(200, 'Logged out of all sessions successfully').send(res);
});

module.exports = { register, login, refresh, logout, logoutAll };
