const saleRepository = require("../repositories/sale.repository");
const userRepository = require("../repositories/user.repository");
const ApiError = require("../utils/ApiError");

// SaleService
 
class SaleService {
  async createSale({ userId, brand, earning }) {
    const user = await userRepository.findByUserId(userId);
    if (!user) {
      throw ApiError.notFound(
        `User '${userId}' not found. Create the user before adding sales.`,
      );
    }
    return saleRepository.create({ userId, brand, earning });
  }

  async getSale(saleId) {
    const sale = await saleRepository.findById(saleId);
    if (!sale) {
      throw ApiError.notFound(`Sale '${saleId}' not found`);
    }
    return sale;
  }

  async listSales({ userId, status }) {
    return saleRepository.findAll({ userId, status });
  }
}

module.exports = new SaleService();
