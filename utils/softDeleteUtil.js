const mongoose = require('mongoose');

/**
 * Shared soft-delete schema plugin & query/mutation helpers (Task 93 [X-17]).
 */
function applySoftDeleteSchema(schema) {
  schema.add({
    isDeleted: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  });
}

function activeFilter(extra = {}) {
  return { ...extra, isDeleted: { $ne: true } };
}

async function softDeleteById(Model, id, userId = null) {
  return Model.findByIdAndUpdate(
    id,
    {
      $set: {
        isDeleted: true,
        deletedAt: new Date(),
        deletedBy: userId || null,
      },
    },
    { new: true }
  );
}

async function restoreById(Model, id) {
  return Model.findByIdAndUpdate(
    id,
    {
      $set: {
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
      },
    },
    { new: true }
  );
}

module.exports = {
  applySoftDeleteSchema,
  activeFilter,
  softDeleteById,
  restoreById,
};
