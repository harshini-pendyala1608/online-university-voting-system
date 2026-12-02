class AppError extends Error {
  constructor(status, message, code = 'ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const badRequest = (msg, code = 'VALIDATION_ERROR') => new AppError(400, msg, code);
const unauthorized = (msg = 'Please log in to continue.') => new AppError(401, msg, 'UNAUTHENTICATED');
const forbidden = (msg = 'You do not have permission to do that.', code = 'FORBIDDEN') => new AppError(403, msg, code);
const notFound = (msg = 'Not found.') => new AppError(404, msg, 'NOT_FOUND');
const conflict = (msg, code = 'CONFLICT') => new AppError(409, msg, code);

module.exports = { AppError, badRequest, unauthorized, forbidden, notFound, conflict };
