const crypto = require('crypto');
const { REFRESH_TOKEN_EXPIRES_IN_DAYS } = require('../config/constants');


const generateRefreshTokenValue = () => crypto.randomBytes(48).toString('hex');

const hashToken = (rawToken) => crypto.createHash('sha256').update(rawToken).digest('hex');

const getRefreshTokenExpiry = () =>
  new Date(Date.now() + REFRESH_TOKEN_EXPIRES_IN_DAYS * 24 * 60 * 60 * 1000);

module.exports = { generateRefreshTokenValue, hashToken, getRefreshTokenExpiry };
