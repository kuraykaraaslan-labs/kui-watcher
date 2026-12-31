import { expect, it } from 'vitest';
import { refusalFor } from './api_key.types';

it('a key that reads changes nothing, and no key reaches what belongs to the owner', () => {
  for (const path of ['/api/watches', '/api/watches/1/history', '/api/incidents/export', '/api/export']) expect(refusalFor('READ', 'GET', path), path).toBeNull();
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) expect(refusalFor('READ', method, '/api/watches/1')).toBe('ONLY_READS');
  expect(refusalFor('READ', 'GET', '/api/facts/1/beat')).toBe('ONLY_READS');
  expect([refusalFor('WRITE', 'GET', '/api/facts/1/beat'), refusalFor('WRITE', 'POST', '/api/import')]).toEqual([null, null]);
  for (const path of ['/api/api-keys', '/api/channels', '/api/places', '/api/sso-roles', '/api/audit-logs', '/api/auth/me', '/api/status-pages', '/api/deployers', '/api/watchesx', '/api//watches', '/watches']) expect(refusalFor('WRITE', 'GET', path), path).toBe('NOT_FOR_KEYS');
});
