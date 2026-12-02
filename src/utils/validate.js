const { badRequest } = require('./errors');

function text(value, field, { min = 1, max = 255, required = true, pattern, patternMessage } = {}) {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    if (required) throw badRequest(`${field} is required.`);
    return null;
  }
  if (typeof value !== 'string') throw badRequest(`${field} must be text.`);
  const v = value.trim();
  if (v.length < min) throw badRequest(`${field} must be at least ${min} characters.`);
  if (v.length > max) throw badRequest(`${field} must be at most ${max} characters.`);
  if (pattern && !pattern.test(v)) throw badRequest(patternMessage || `${field} is not in a valid format.`);
  return v;
}

function int(value, field, { min, max, required = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw badRequest(`${field} is required.`);
    return null;
  }
  const n = Number(value);
  if (!Number.isInteger(n)) throw badRequest(`${field} must be a whole number.`);
  if (min !== undefined && n < min) throw badRequest(`${field} must be at least ${min}.`);
  if (max !== undefined && n > max) throw badRequest(`${field} must be at most ${max}.`);
  return n;
}

function date(value, field) {
  if (!value) throw badRequest(`${field} is required.`);
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw badRequest(`${field} is not a valid date.`);
  return d;
}

function id(value, field = 'id') {
  return int(value, field, { min: 1 });
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const STUDENT_ID = /^[A-Za-z0-9]{5,20}$/;

function password(value) {
  const v = text(value, 'Password', { min: 8, max: 72 });
  if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) {
    throw badRequest('Password must contain at least one letter and one number.');
  }
  return v;
}

module.exports = { text, int, date, id, password, EMAIL, STUDENT_ID };
