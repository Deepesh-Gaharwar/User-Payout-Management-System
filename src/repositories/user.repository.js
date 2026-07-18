const User = require("../models/User");

// UserRepository
class UserRepository {
  async create({ userId, name, passwordHash, role }) {
    return User.create({ userId, name, passwordHash, role });
  }

  async findByUserId(userId) {
    return User.findOne({ userId });
  }

  async findByUserIdWithPassword(userId) {
    return User.findOne({ userId }).select("+passwordHash");
  }

  async findById(id) {
    return User.findById(id);
  }

  
  async incrementBalance(userId, amount, session = null) {
    return User.findOneAndUpdate(
      { userId },
      { $inc: { withdrawableBalance: amount } },
      { new: true, session },
    );
  }

  async setLastWithdrawalAt(userId, date, session = null) {
    return User.findOneAndUpdate(
      { userId },
      { $set: { lastWithdrawalAt: date } },
      { new: true, session },
    );
  }


  async updateRole(userId, role) {
    return User.findOneAndUpdate({ userId }, { $set: { role } }, { new: true });
  }
}

module.exports = new UserRepository();
