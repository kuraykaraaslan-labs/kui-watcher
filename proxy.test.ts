// @vitest-environment node
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { config, proxy } from './proxy';

const visit = (path: string, cookie?: string) =>
  proxy(new NextRequest(`http://panel.test${path}`, cookie ? { headers: { cookie } } : undefined));
const guarded = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);

describe('proxy', () => {
  it('sends a visitor without a session to the sign-in page and remembers the address', () => {
    expect(visit('/settings/audit-log?page=2').headers.get('location')).toBe('http://panel.test/login?next=%2Fsettings%2Faudit-log%3Fpage%3D2');
    expect(visit('/').headers.get('location')).toBe('http://panel.test/login');
  });

  it('lets a visitor with either cookie through', () => {
    for (const cookie of ['accessToken=x', 'refreshToken=x']) expect(visit('/settings', cookie).headers.get('location')).toBeNull();
  });

  it('lets the API answer strangers itself', () => {
    for (const path of ['/api/health', '/api/v1/system/auth/me']) expect(visit(path).headers.get('location')).toBeNull();
  });

  it('refuses changes that come from another host, also from an app on the same domain', () => {
    const change = (headers: Record<string, string>, method = 'POST', path = '/api/v1/system/sites') =>
      proxy(new NextRequest(`https://watch.test${path}`, { method, headers })).status;
    for (const site of ['same-site', 'cross-site', 'none']) expect(change({ 'sec-fetch-site': site }), site).toBe(403);
    expect(change({ 'sec-fetch-site': 'same-site' }, 'DELETE', '/system/api/sites/1')).toBe(403);
    expect(change({ origin: 'https://app.test' })).toBe(403);
    expect(change({ 'sec-fetch-site': 'same-origin', origin: 'https://watch.test' })).toBe(200);
    expect(change({})).toBe(200);
    expect(change({ 'sec-fetch-site': 'same-site' }, 'GET')).toBe(200);
  });

  it('guards every page, also ones whose name begins like an open path', () => {
    for (const path of ['/', '/settings', '/loginx', '/login/x', '/apix', '/system/apix', '/api/v1/system/sites', '/system/api/sites']) expect(guarded(path), path).toBe(true);
    for (const path of ['/login', '/_next/static/a.js', '/icon.svg', '/apple-icon.png']) expect(guarded(path), path).toBe(false);
  });
});
