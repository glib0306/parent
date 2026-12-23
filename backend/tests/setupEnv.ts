// Tests never touch the development database.
process.env.NODE_ENV = 'test';
process.env.DB_NAME = process.env.TEST_DB_NAME || 'slppcs_test';
process.env.AI_SERVICE_URL = process.env.TEST_AI_SERVICE_URL || 'http://127.0.0.1:5999'; // unreachable unless overridden
