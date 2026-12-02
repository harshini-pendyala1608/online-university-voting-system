require('dotenv').config({ quiet: true });

const env = process.env.NODE_ENV || 'development';

function readRequired(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable ${name}. Copy .env.example to .env and fill it in.`);
  }
  return value;
}

module.exports = {
  env,
  isProduction: env === 'production',
  isTest: env === 'test',
  port: Number(process.env.PORT) || 3000,
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: readRequired('DB_USER'),
    password: process.env.DB_PASSWORD || '',
    database: readRequired('DB_NAME'),
  },
  sessionSecret: readRequired('SESSION_SECRET'),
  sessionStore: process.env.SESSION_STORE || 'mysql', // 'mysql' or 'memory' (tests)
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS) || 12,
  loginRateLimit: Number(process.env.LOGIN_RATE_LIMIT) || 20, // attempts per 15 min per IP
};
