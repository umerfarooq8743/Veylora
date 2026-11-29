const mongoose = require('mongoose');
const { AppError } = require('../http/errors');
const { logger } = require('../logger');

function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    error: { code: 'ROUTE_NOT_FOUND', message: `No route for ${req.method} ${req.path}` },
    requestId: req.id
  });
}

/**
 * Converts every error into the standard envelope. Internal details (stack traces,
 * raw database errors) are logged server-side and never returned to clients.
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(error, req, res, _next) {
  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Something went wrong. Please try again.';
  let details;

  if (error instanceof AppError) {
    ({ status, code, message, details } = error);
  } else if (error instanceof mongoose.Error.ValidationError) {
    status = 422;
    code = 'VALIDATION_ERROR';
    message = 'Some fields are invalid.';
    details = Object.values(error.errors).map((item) => ({ path: item.path, message: item.message }));
  } else if (error instanceof mongoose.Error.CastError) {
    status = 400;
    code = 'BAD_REQUEST';
    message = `Invalid value for ${error.path}.`;
  } else if (error?.code === 11000) {
    status = 409;
    code = 'DUPLICATE';
    const field = Object.keys(error.keyPattern || {}).filter((key) => key !== 'businessId').join(', ');
    message = field ? `A record with this ${field} already exists.` : 'This record already exists.';
  } else if (error?.type === 'entity.too.large') {
    status = 413;
    code = 'PAYLOAD_TOO_LARGE';
    message = 'The request body is too large.';
  } else if (error?.type === 'entity.parse.failed') {
    status = 400;
    code = 'INVALID_JSON';
    message = 'The request body is not valid JSON.';
  } else if (error?.name === 'MulterError') {
    status = 400;
    code = 'UPLOAD_ERROR';
    message = error.code === 'LIMIT_FILE_SIZE' ? 'The file is too large.' : 'The upload is invalid.';
  }

  if (status >= 500) {
    logger.error('Unhandled request error', { requestId: req.id, method: req.method, path: req.path, error });
  }

  res.status(status).json({
    success: false,
    error: details ? { code, message, details } : { code, message },
    requestId: req.id
  });
}

module.exports = { errorHandler, notFoundHandler };
