const bcrypt = require("bcryptjs");
const userRepository = require("../repositories/user.repository");
const refreshTokenRepository = require("../repositories/refreshToken.repository");
const { signAccessToken } = require("../utils/jwt");
const {
  generateRefreshTokenValue,
  hashToken,
  getRefreshTokenExpiry,
} = require("../utils/tokens");
const ApiError = require("../utils/ApiError");
const { ROLES } = require("../config/constants");

const SALT_ROUNDS = 10;

// AuthService
class AuthService {
  async register({ userId, name, password }) {
    const existing = await userRepository.findByUserId(userId);
    if (existing) {
      throw ApiError.conflict(`User with userId '${userId}' already exists`);
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    const user = await userRepository.create({
      userId,
      name,
      passwordHash,
      role: ROLES.USER,
    });

    return { userId: user.userId, name: user.name, role: user.role };
  }

  async _issueTokenPair(user) {
    const accessToken = signAccessToken({
      userId: user.userId,
      role: user.role,
    });

    const rawRefreshToken = generateRefreshTokenValue();
    await refreshTokenRepository.create({
      userId: user.userId,
      tokenHash: hashToken(rawRefreshToken),
      expiresAt: getRefreshTokenExpiry(),
    });

    return { accessToken, refreshToken: rawRefreshToken };
  }

  async login({ userId, password }) {
    const user = await userRepository.findByUserIdWithPassword(userId);
    if (!user) {
      throw ApiError.unauthorized("Invalid userId or password");
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      throw ApiError.unauthorized("Invalid userId or password");
    }

    const tokens = await this._issueTokenPair(user);

    return {
      ...tokens,
      user: { userId: user.userId, name: user.name, role: user.role },
    };
  }

  
  async refresh({ refreshToken }) {
    const tokenHash = hashToken(refreshToken);
    const existingRecord =
      await refreshTokenRepository.findValidByHash(tokenHash);

    if (!existingRecord) {
      throw ApiError.unauthorized(
        "Invalid, expired, or already-used refresh token. Please log in again.",
      );
    }

    const user = await userRepository.findByUserId(existingRecord.userId);
    if (!user) {
      throw ApiError.unauthorized(
        "Account no longer exists. Please log in again.",
      );
    }

    await refreshTokenRepository.revokeByHash(tokenHash);

    const tokens = await this._issueTokenPair(user);

    return {
      ...tokens,
      user: { userId: user.userId, name: user.name, role: user.role },
    };
  }

  
  async logout({ refreshToken }) {
    await refreshTokenRepository.revokeByHash(hashToken(refreshToken));
  }

  
  async logoutAll(userId) {
    await refreshTokenRepository.revokeAllForUser(userId);
  }
}

module.exports = new AuthService();
