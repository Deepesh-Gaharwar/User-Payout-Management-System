const Sale = require("../models/Sale");
const { SALE_STATUS } = require("../config/constants");

// SaleRepository

class SaleRepository {
  async create({ userId, brand, earning }) {
    return Sale.create({ userId, brand, earning });
  }

  async findById(id) {
    return Sale.findById(id);
  }

  async findAll({ userId, status } = {}) {
    const filter = {};
    if (userId) filter.userId = userId;
    if (status) filter.status = status;
    return Sale.find(filter).sort({ createdAt: -1 });
  }


  async findPendingSalesWithoutAdvance() {
    return Sale.find({ status: SALE_STATUS.PENDING, advancePaidFlag: false });
  }

  async markAdvancePaid(saleId, advanceAmount, session = null) {
    return Sale.findOneAndUpdate(
      { _id: saleId, advancePaidFlag: false },
      {
        $set: {
          advancePaid: advanceAmount,
          advancePaidFlag: true,
          advancePaidAt: new Date(),
        },
      },
      { new: true, session },
    );
  }

  
  async reconcile(saleId, { status, finalAdjustment }, session = null) {
    return Sale.findOneAndUpdate(
      { _id: saleId, status: SALE_STATUS.PENDING, isReconciled: false },
      {
        $set: {
          status,
          isReconciled: true,
          finalAdjustment,
          reconciledAt: new Date(),
        },
      },
      { new: true, session },
    );
  }
}

module.exports = new SaleRepository();
