const mongoose = require('mongoose');

const withTransaction = async (work) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (err) {
    const isUnsupportedStandalone =
      err?.message?.includes('Transaction numbers') ||
      err?.errorLabels?.includes('IllegalOperation');

    if (isUnsupportedStandalone) {
      console.warn(
        '[withTransaction] Replica set not detected - falling back to non-transactional execution.'
      );
      return work(null);
    }
    throw err;
  } finally {
    await session.endSession();
  }
};

module.exports = withTransaction;
