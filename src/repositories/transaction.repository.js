const Transaction = require("../models/Transaction");

// TransactionRepository

class TransactionRepository {
  async record(
    {
      userId,
      type,
      amount,
      balanceAfter,
      referenceType,
      referenceId,
      description,
    },
    session = null,
  ) {
    const docs = await Transaction.create(
      [
        {
          userId,
          type,
          amount,
          balanceAfter,
          referenceType,
          referenceId,
          description,
        },
      ],
      { session },
    );
    return docs[0];
  }

  async findByUserId(userId) {
    return Transaction.find({ userId }).sort({ createdAt: -1 });
  }
}

module.exports = new TransactionRepository();
