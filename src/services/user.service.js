const userRepository = require("../repositories/user.repository");
const transactionRepository = require("../repositories/transaction.repository");
const refreshTokenRepository = require("../repositories/refreshToken.repository");
const ApiError = require("../utils/ApiError");

// UserService
class UserService {
  async getUser(userId) {
    const user = await userRepository.findByUserId(userId);
    if (!user) {
      throw ApiError.notFound(`User '${userId}' not found`);
    }
    return user;
  }

  async getLedger(userId) {
    await this.getUser(userId);
    return transactionRepository.findByUserId(userId);
  }

  
  async updateRole(userId, role) {
    const updated = await userRepository.updateRole(userId, role);
    if (!updated) {
      throw ApiError.notFound(`User '${userId}' not found`);
    }

    await refreshTokenRepository.revokeAllForUser(userId);

    return updated;
  }
}

module.exports = new UserService();
