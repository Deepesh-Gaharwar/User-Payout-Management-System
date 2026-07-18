const Joi = require('joi');
const { SALE_STATUS, WITHDRAWAL_STATUS, ROLES } = require('../config/constants');

const schemas = {
  register: Joi.object({
    userId: Joi.string().trim().min(1).required(),
    name: Joi.string().trim().min(1).required(),
    password: Joi.string().min(6).required(),
  }),

  login: Joi.object({
    userId: Joi.string().trim().min(1).required(),
    password: Joi.string().required(),
  }),

  refreshToken: Joi.object({
    refreshToken: Joi.string().trim().min(1).required(),
  }),

  updateUserRole: Joi.object({
    role: Joi.string().valid(ROLES.ADMIN, ROLES.USER).required(),
  }),

  createSale: Joi.object({
    userId: Joi.string().trim().min(1).optional(),
    brand: Joi.string().trim().min(1).required(),
    earning: Joi.number().min(0).required(),
  }),

  reconcileSale: Joi.object({
    status: Joi.string()
      .valid(SALE_STATUS.APPROVED, SALE_STATUS.REJECTED)
      .required(),
  }),

  initiateWithdrawal: Joi.object({
    userId: Joi.string().trim().min(1).optional(),
    amount: Joi.number().greater(0).required(),
  }),

  updateWithdrawalStatus: Joi.object({
    status: Joi.string()
      .valid(
        WITHDRAWAL_STATUS.COMPLETED,
        WITHDRAWAL_STATUS.CANCELLED,
        WITHDRAWAL_STATUS.REJECTED,
        WITHDRAWAL_STATUS.FAILED
      )
      .required(),
  }),
};

module.exports = schemas;
