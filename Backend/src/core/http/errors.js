class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.expose = true;
  }
}

const errors = {
  badRequest: (message = 'The request is invalid.', details) => new AppError(400, 'BAD_REQUEST', message, details),
  validation: (details, message = 'Some fields are invalid.') => new AppError(422, 'VALIDATION_ERROR', message, details),
  unauthorized: (message = 'Authentication is required.', code = 'UNAUTHORIZED') => new AppError(401, code, message),
  forbidden: (message = 'You do not have permission to perform this action.', code = 'FORBIDDEN') =>
    new AppError(403, code, message),
  notFound: (resource = 'Resource') => new AppError(404, 'NOT_FOUND', `${resource} was not found.`),
  conflict: (message = 'The request conflicts with the current state.', code = 'CONFLICT', details) =>
    new AppError(409, code, message, details),
  tooMany: (message = 'Too many requests. Please try again later.') => new AppError(429, 'RATE_LIMITED', message),
  unavailable: (message = 'This capability is not configured.', code = 'NOT_CONFIGURED') =>
    new AppError(503, code, message)
};

module.exports = { AppError, errors };
