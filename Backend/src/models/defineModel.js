const mongoose = require('mongoose');

/**
 * Registers a model once and returns it. Re-requiring a file (watch mode, test workers)
 * gets the registered model back instead of an OverwriteModelError.
 * @param {string} name
 * @param {mongoose.Schema<any, any, any, any, any, any, any, any>} schema
 * @returns {mongoose.Model<any>}
 */
function defineModel(name, schema) {
  return mongoose.models[name] || mongoose.model(name, schema);
}

module.exports = { defineModel };
