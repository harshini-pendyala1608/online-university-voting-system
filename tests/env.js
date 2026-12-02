// Test configuration. DB_HOST, DB_USER and DB_PASSWORD come from your .env file.
process.env.NODE_ENV = 'test';
process.env.DB_NAME = process.env.TEST_DB_NAME || 'university_voting_test';
process.env.SESSION_STORE = 'memory';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-secret';
process.env.BCRYPT_ROUNDS = '4';
