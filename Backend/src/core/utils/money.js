/**
 * All monetary arithmetic happens in integer minor units (e.g. paisa/cents)
 * to avoid floating-point drift. Values are stored in major units rounded to 2dp.
 */
const toMinor = (amount) => Math.round(Number(amount || 0) * 100);
const fromMinor = (minor) => Math.round(minor) / 100;
const roundMoney = (amount) => fromMinor(toMinor(amount));

module.exports = { toMinor, fromMinor, roundMoney };
