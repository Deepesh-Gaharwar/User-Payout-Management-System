const roundMoney = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

module.exports = { roundMoney };
