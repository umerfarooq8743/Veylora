const mongoose = require('mongoose');
const { defineModel } = require('./defineModel');
const { isValidPermission } = require('../core/permissions/catalogue');

const roleSchema = new mongoose.Schema(
  {
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    permissions: {
      type: [String],
      validate: {
        validator: (permissions) => permissions.every(isValidPermission),
        message: 'Unknown permission in role'
      },
      default: []
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
  },
  { timestamps: true }
);

roleSchema.index({ businessId: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

module.exports = defineModel('Role', roleSchema);
