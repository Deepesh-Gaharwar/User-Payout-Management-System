const saleRepository = require("../repositories/sale.repository");
const userRepository = require("../repositories/user.repository");
const transactionRepository = require("../repositories/transaction.repository");
const withTransaction = require("../utils/withTransaction");
const { roundMoney } = require("../utils/money");
const ApiError = require("../utils/ApiError");

const {
  SALE_STATUS,
  TRANSACTION_TYPE,
  ADVANCE_PAYOUT_PERCENTAGE,
} = require("../config/constants");

// PayoutService
 
class PayoutService {

  async runAdvancePayoutJob() {
    const eligibleSales = await saleRepository.findPendingSalesWithoutAdvance();

    const processed = [];
    const skipped = [];

    for (const sale of eligibleSales) {
      const advanceAmount = roundMoney(
        (sale.earning * ADVANCE_PAYOUT_PERCENTAGE) / 100,
      );

      const result = await withTransaction(async (session) => {
        const updatedSale = await saleRepository.markAdvancePaid(
          sale._id,
          advanceAmount,
          session,
        );

        if (!updatedSale) return null;

        const user = await userRepository.incrementBalance(
          sale.userId,
          advanceAmount,
          session,
        );
        if (!user) {
          throw ApiError.notFound(
            `User '${sale.userId}' not found while paying advance`,
          );
        }

        await transactionRepository.record(
          {
            userId: sale.userId,
            type: TRANSACTION_TYPE.ADVANCE_CREDIT,
            amount: advanceAmount,
            balanceAfter: user.withdrawableBalance,
            referenceType: "Sale",
            referenceId: sale._id,
            description: `Advance payout (${ADVANCE_PAYOUT_PERCENTAGE}% of ₹${sale.earning}) for sale ${sale._id}`,
          },
          session,
        );

        return { saleId: sale._id, userId: sale.userId, advanceAmount };
      });

      if (result) processed.push(result);
      else
        skipped.push({
          saleId: sale._id,
          reason: "already paid (race with another run)",
        });
    }

    return {
      totalEligible: eligibleSales.length,
      totalProcessed: processed.length,
      totalSkipped: skipped.length,
      processed,
      skipped,
    };
  }

  async reconcileSale(saleId, newStatus) {
    const sale = await saleRepository.findById(saleId);
    if (!sale) {
      throw ApiError.notFound(`Sale '${saleId}' not found`);
    }

    if (sale.status !== SALE_STATUS.PENDING || sale.isReconciled) {
      throw ApiError.conflict(
        `Sale '${saleId}' has already been reconciled (current status: '${sale.status}'). ` +
          `A sale can only be reconciled once.`,
      );
    }

    const finalAdjustment =
      newStatus === SALE_STATUS.APPROVED
        ? roundMoney(sale.earning - sale.advancePaid)
        : roundMoney(-sale.advancePaid);

    const result = await withTransaction(async (session) => {
      const updatedSale = await saleRepository.reconcile(
        saleId,
        { status: newStatus, finalAdjustment },
        session,
      );

      if (!updatedSale) {
        throw ApiError.conflict(
          `Sale '${saleId}' was already reconciled by another request`,
        );
      }

      const user = await userRepository.incrementBalance(
        sale.userId,
        finalAdjustment,
        session,
      );
      if (!user) {
        throw ApiError.notFound(
          `User '${sale.userId}' not found while reconciling sale`,
        );
      }

      await transactionRepository.record(
        {
          userId: sale.userId,
          type:
            finalAdjustment >= 0
              ? TRANSACTION_TYPE.FINAL_ADJUSTMENT_CREDIT
              : TRANSACTION_TYPE.FINAL_ADJUSTMENT_DEBIT,
          amount: finalAdjustment,
          balanceAfter: user.withdrawableBalance,
          referenceType: "Sale",
          referenceId: sale._id,
          description: `Final payout adjustment for sale ${sale._id} (status: ${newStatus})`,
        },
        session,
      );

      return { sale: updatedSale, user };
    });

    return result;
  }
}

module.exports = new PayoutService();
