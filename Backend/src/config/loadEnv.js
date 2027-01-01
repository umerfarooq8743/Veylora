const path = require('path');
const dotenv = require('dotenv');

/** Loads Backend/.env. Variables that are already set win, so explicit environments stay explicit. */
function loadEnv() {
  // `quiet` silences the banner newer dotenv 16 releases print; older typings don't list it.
  const options = /** @type {import('dotenv').DotenvConfigOptions} */ ({ path: path.resolve(__dirname, '../../.env'), quiet: true });
  dotenv.config(options);
}

module.exports = { loadEnv };
