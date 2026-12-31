import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

process.env.DATABASE_URL = 'postgresql://unused:unused@127.0.0.1:1/unused';
process.env.ACCESS_TOKEN_SECRET = 'unit-test-secret-unit-test-secret-1';
process.env.SETTINGS_ENCRYPTION_KEY = 'ab'.repeat(32);

// Testing Library only does this by itself when the test functions are global.
afterEach(cleanup);
