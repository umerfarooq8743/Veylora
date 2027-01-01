const mongoose = require('mongoose');
const { defineModel } = require('./defineModel');

const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 }
});

const Counter = defineModel('Counter', counterSchema);

/** Atomically returns the next value of a named sequence. */
async function nextSequence(name) {
  const counter = await Counter.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true }
  ).lean();
  return counter.seq;
}

module.exports = { Counter, nextSequence };
