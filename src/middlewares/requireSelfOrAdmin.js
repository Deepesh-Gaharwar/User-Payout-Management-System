const ApiError = require("../utils/ApiError");
const { ROLES } = require("../config/constants");


const requireSelfOrAdmin =
  (paramName = "userId") =>
  (req, res, next) => {
    if (!req.user) {
      return next(ApiError.unauthorized("Authentication required"));
    }

    const targetUserId = req.params[paramName];
    if (req.user.role === ROLES.ADMIN || req.user.userId === targetUserId) {
      return next();
    }

    return next(ApiError.forbidden("You can only access your own data"));
  };

module.exports = requireSelfOrAdmin;
