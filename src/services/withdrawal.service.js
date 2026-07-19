const withdrawalRepository = require("../repositories/withdrawal.repository");
const userRepository = require("../repositories/user.repository");
const transactionRepository = require("../repositories/transaction.repository");
const withTransaction = require("../utils/withTransaction");
const { roundMoney } = require("../utils/money");
const ApiError = require("../utils/ApiError");
const {
  WITHDRAWAL_STATUS,
  WITHDRAWAL_RECOVERABLE_STATUSES,
  TRANSACTION_TYPE,
  WITHDRAWAL_COOLDOWN_HOURS,
} = require("../config/constants");

const COOLDOWN_MS = WITHDRAWAL_COOLDOWN_HOURS * 60 * 60 * 1000;

// WithdrawalService
 
class WithdrawalService {
  async initiateWithdrawal({ userId, amount }) {
    const user = await userRepository.findByUserId(userId);
    if (!user) {
      throw ApiError.notFound(`User '${userId}' not found`);
    }

    if (amount <= 0) {
      throw ApiError.badRequest("Withdrawal amount must be greater than 0");
    }

    if (amount > user.withdrawableBalance) {
      throw ApiError.badRequest(
        `Insufficient balance. Available: ₹${user.withdrawableBalance}, requested: ₹${amount}`,
      );
    }

    if (user.lastWithdrawalAt) {
      const elapsedMs = Date.now() - new Date(user.lastWithdrawalAt).getTime();
      if (elapsedMs < COOLDOWN_MS) {
        const retryAfterMs = COOLDOWN_MS - elapsedMs;
        throw ApiError.conflict(
          `Only one withdrawal is allowed every ${WITHDRAWAL_COOLDOWN_HOURS} hours. ` +
            `Try again in ${Math.ceil(retryAfterMs / (60 * 1000))} minute(s).`,
        );
      }
    }

    const result = await withTransaction(async (session) => {
      const withdrawal = await withdrawalRepository.create(
        { userId, amount },
        session,
      );

      const updatedUser = await userRepository.incrementBalance(
        userId,
        -amount,
        session,
      );
      await userRepository.setLastWithdrawalAt(userId, new Date(), session);

      await transactionRepository.record(
        {
          userId,
          type: TRANSACTION_TYPE.WITHDRAWAL_DEBIT,
          amount: -amount,
          balanceAfter: updatedUser.withdrawableBalance,
          referenceType: "Withdrawal",
          referenceId: withdrawal._id,
          description: `Withdrawal initiated for ₹${amount}`,
        },
        session,
      );

      return withdrawal;
    });

    return result;
  }

  async listWithdrawals(userId) {
    const user = await userRepository.findByUserId(userId);
    if (!user) {
      throw ApiError.notFound(`User '${userId}' not found`);
    }
    return withdrawalRepository.findByUserId(userId);
  }

  async updateWithdrawalStatus(withdrawalId, newStatus) {
    const withdrawal = await withdrawalRepository.findById(withdrawalId);
    if (!withdrawal) {
      throw ApiError.notFound(`Withdrawal '${withdrawalId}' not found`);
    }

    if (withdrawal.status !== WITHDRAWAL_STATUS.INITIATED) {
      throw ApiError.conflict(
        `Withdrawal '${withdrawalId}' is already in a terminal state ('${withdrawal.status}') and cannot be updated again`,
      );
    }

    const isRecoverable = WITHDRAWAL_RECOVERABLE_STATUSES.includes(newStatus);

    const result = await withTransaction(async (session) => {
      const updatedWithdrawal = await withdrawalRepository.updateStatus(
        withdrawalId,
        newStatus,
        session,
      );
      if (!updatedWithdrawal) {
        throw ApiError.conflict(
          `Withdrawal '${withdrawalId}' was already updated by another request`,
        );
      }

      if (!isRecoverable) {
        return { withdrawal: updatedWithdrawal, user: null };
      }

      const creditAmount = roundMoney(withdrawal.amount);
      const updatedUser = await userRepository.incrementBalance(
        withdrawal.userId,
        creditAmount,
        session,
      );

      await userRepository.setLastWithdrawalAt(
        withdrawal.userId,
        null,
        session,
      );

      await transactionRepository.record(
        {
          userId: withdrawal.userId,
          type: TRANSACTION_TYPE.WITHDRAWAL_RECOVERY_CREDIT,
          amount: creditAmount,
          balanceAfter: updatedUser.withdrawableBalance,
          referenceType: "Withdrawal",
          referenceId: withdrawal._id,
          description: `Withdrawal ${withdrawal._id} marked '${newStatus}' - amount credited back`,
        },
        session,
      );

      return { withdrawal: updatedWithdrawal, user: updatedUser };
    });

    return result;
  }
}

module.exports = new WithdrawalService();
