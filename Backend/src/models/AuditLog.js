const mongoose = require('mongoose');
const { defineModel } = require('./defineModel');

const auditLogSchema = new mongoose.Schema(
  {
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorName: { type: String, maxlength: 120, default: '' },
    actorEmail: { type: String, maxlength: 254, default: '' },
    businessId: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', default: null },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Branch', default: null },
    action: { type: String, required: true, maxlength: 80 },
    resourceType: { type: String, required: true, maxlength: 40 },
    resourceId: { type: String, maxlength: 64, default: null },
    before: { type: mongoose.Schema.Types.Mixed, default: null },
    after: { type: mongoose.Schema.Types.Mixed, default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: null },
    ip: { type: String, maxlength: 64, default: '' },
    userAgent: { type: String, maxlength: 300, default: '' }
  },
  { timestamps: { createdAt: true, updatedAt: false }, minimize: false }
);

auditLogSchema.index({ businessId: 1, createdAt: -1 });
auditLogSchema.index({ actorId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ resourceType: 1, resourceId: 1, createdAt: -1 });

// Audit entries are append-only through the application.
function blockMutation() {
  throw new Error('Audit log entries are immutable');
}
/** @type {any[]} */
const MUTATIONS = ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete'];
for (const hook of MUTATIONS) {
  auditLogSchema.pre(hook, { document: true, query: true }, blockMutation);
}
auditLogSchema.pre('save', function onlyInsert() {
  if (!this.isNew) throw new Error('Audit log entries are immutable');
});

module.exports = defineModel('AuditLog', auditLogSchema);
