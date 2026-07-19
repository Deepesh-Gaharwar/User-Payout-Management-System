const Withdrawal = require("../models/Withdrawal");
const { WITHDRAWAL_STATUS } = require("../config/constants");

// WithdrawalRepository

class WithdrawalRepository {
  async create({ userId, amount }, session = null) {
    const docs = await Withdrawal.create([{ userId, amount }], { session });
    return docs[0];
  }

  async findById(id) {
    return Withdrawal.findById(id);
  }

  async findByUserId(userId) {
    return Withdrawal.find({ userId }).sort({ createdAt: -1 });
  }

  async updateStatus(withdrawalId, status, session = null) {
    return Withdrawal.findOneAndUpdate(
      { _id: withdrawalId, status: WITHDRAWAL_STATUS.INITIATED },
      { $set: { status, recoveredAt: new Date() } },
      { new: true, session },
    );
  }
}

module.exports = new WithdrawalRepository();
