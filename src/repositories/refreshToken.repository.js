const RefreshToken = require("../models/RefreshToken");

// RefreshTokenRepository
class RefreshTokenRepository {
  async create({ userId, tokenHash, expiresAt }) {
    return RefreshToken.create({ userId, tokenHash, expiresAt });
  }

  async findValidByHash(tokenHash) {
    return RefreshToken.findOne({
      tokenHash,
      revoked: false,
      expiresAt: { $gt: new Date() },
    });
  }

  async revokeByHash(tokenHash) {
    return RefreshToken.findOneAndUpdate(
      { tokenHash },
      { $set: { revoked: true, revokedAt: new Date() } },
      { new: true },
    );
  }

  async revokeAllForUser(userId) {
    return RefreshToken.updateMany(
      { userId, revoked: false },
      { $set: { revoked: true, revokedAt: new Date() } },
    );
  }
}

module.exports = new RefreshTokenRepository();
