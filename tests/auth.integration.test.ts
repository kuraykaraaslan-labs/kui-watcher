import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import * as auditLogs from '@/app/api/audit-logs/route';
import * as logout from '@/app/api/auth/logout/route';
import * as me from '@/app/api/auth/me/route';
import * as refresh from '@/app/api/auth/refresh/route';
import { systemRepository } from '@/libs/typeorm';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import { AuditLog } from '@/modules/audit_log/entities/AuditLog';
import { User } from '@/modules/user/entities/User';
import { UserSession } from '@/modules/user_session/entities/UserSession';
import UserSessionService, { ROTATION_GRACE_MS } from '@/modules/user_session/user_session.service';
import { createAdmin } from './user';

type Handler = (request: NextRequest) => Promise<Response>;
type Cookies = Record<string, string>;

function call(handler: Handler, { cookies = {}, body, address = '10.0.0.1', query = '' }: { cookies?: Cookies; body?: unknown; address?: string; query?: string } = {}) {
  return handler(new NextRequest(`http://panel.test/${query}`, {
    method: handler === me.GET || handler === auditLogs.GET ? 'GET' : 'POST',
    headers: { 'x-forwarded-for': address, cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  }));
}
const setCookies = (response: Response): Cookies =>
  Object.fromEntries(response.headers.getSetCookie().map((line) => line.split(';')[0]!.split('=') as [string, string]));

/** How people sign in is tested in sso.integration.test.ts. */
const signIn = async (): Promise<Cookies> => UserSessionService.create((await createAdmin()).userId);
const actions = async () => (await (await systemRepository(AuditLog)).find({ order: { createdAt: 'ASC' } })).map((row) => row.action);

it('stops one address after 20 requests a minute and leaves others alone', async () => {
  const statuses: number[] = [];
  for (let i = 0; i < 21; i++) statuses.push((await call(refresh.POST)).status);
  expect(statuses).toEqual([...Array.from({ length: 20 }, () => 401), 429]);
  expect((await call(refresh.POST, { address: '10.0.0.2' })).status).toBe(401);
});

describe('sessions', () => {
  it('leave only hashes in the database, and end when the account is disabled', async () => {
    const cookies = await signIn();
    const [session] = await (await systemRepository(UserSession)).find();
    for (const token of Object.values(cookies)) expect(Object.values(session!)).not.toContain(token);
    expect((await call(me.GET, { cookies })).status).toBe(200);
    await (await systemRepository(User)).update({ name: 'Owner' }, { userStatus: 'DISABLED' });
    expect((await call(me.GET, { cookies })).status).toBe(401);
    expect((await call(refresh.POST, { cookies })).status).toBe(401);
  });

  it('refreshes with new tokens and drops the old access token', async () => {
    const old = await signIn();
    const response = await call(refresh.POST, { cookies: old });
    const fresh = setCookies(response);
    expect(fresh.accessToken).not.toBe(old.accessToken);
    expect(fresh.refreshToken).not.toBe(old.refreshToken);
    expect((await call(me.GET, { cookies: fresh })).status).toBe(200);
    expect((await call(me.GET, { cookies: old })).status).toBe(401);
  });

  it('survives two tabs that refresh at the same moment', async () => {
    const old = await signIn();
    const both = await Promise.all([call(refresh.POST, { cookies: old }), call(refresh.POST, { cookies: old })]);
    expect(both.map(({ status }) => status)).toEqual([200, 200]);
    const pairs = both.map(setCookies).filter((cookies) => cookies.accessToken);
    expect(pairs).toHaveLength(1);
    expect((await call(me.GET, { cookies: pairs[0] })).status).toBe(200);
  });

  it('closes the session when an old refresh token comes back later', async () => {
    const old = await signIn();
    const fresh = setCookies(await call(refresh.POST, { cookies: old }));
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + ROTATION_GRACE_MS + 1000 });
    try {
      const reused = await call(refresh.POST, { cookies: old });
      expect(reused.status).toBe(401);
      expect(setCookies(reused).refreshToken).toBe('');
      expect((await call(me.GET, { cookies: fresh })).status).toBe(401);
    } finally {
      vi.useRealTimers();
    }
    expect(await actions()).toContain('SESSION_REUSED');
  });

  it('is closed by any token of before, however old, and a sign-out with one closes it too', async () => {
    const old = await signIn();
    const next = setCookies(await call(refresh.POST, { cookies: old }));
    const last = setCookies(await call(refresh.POST, { cookies: next }));
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + ROTATION_GRACE_MS + 1000 });
    try {
      expect((await call(refresh.POST, { cookies: { refreshToken: `${old.refreshToken!.slice(0, -4)}AAAA` } })).status).toBe(401);
      expect((await call(me.GET, { cookies: last })).status).toBe(200);
      expect((await call(refresh.POST, { cookies: old })).status).toBe(401);
      expect((await call(me.GET, { cookies: last })).status).toBe(401);
    } finally { vi.useRealTimers(); }
    // Somebody else has renewed it meanwhile.
    const mine = await signIn();
    const theirs = setCookies(await call(refresh.POST, { cookies: mine }));
    expect((await call(logout.POST, { cookies: mine })).status).toBe(200);
    expect((await call(me.GET, { cookies: theirs })).status).toBe(401);
  });

  it('refuses an expired refresh token', async () => {
    const cookies = await signIn();
    await (await systemRepository(UserSession)).update({ sessionStatus: 'ACTIVE' }, { expiresAt: new Date(Date.now() - 1000) });
    expect((await call(refresh.POST, { cookies })).status).toBe(401);
  });

  it('ends on sign-out, also when only the refresh token is left', async () => {
    const cookies = await signIn();
    expect((await call(logout.POST, { cookies: { refreshToken: cookies.refreshToken! } })).status).toBe(200);
    expect((await call(me.GET, { cookies })).status).toBe(401);
    expect((await call(refresh.POST, { cookies })).status).toBe(401);
  });

  it('refuses a token that was not signed here', async () => {
    const { accessToken } = await signIn();
    const [header, payload] = accessToken!.split('.');
    const unsigned = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${payload}.`;
    for (const forged of [unsigned, `${header}.${payload}.AAAA`, 'x']) {
      expect((await call(me.GET, { cookies: { accessToken: forged } })).status).toBe(401);
    }
  });
});

describe('audit log', () => {
  it('is closed to strangers and to accounts that are not ADMIN', async () => {
    expect((await call(auditLogs.GET)).status).toBe(401);
    expect((await call(auditLogs.GET, { query: '?page=-1' })).status).toBe(401);
    const cookies = await signIn();
    await (await systemRepository(User)).update({ name: 'Owner' }, { userRole: 'USER' });
    expect((await call(auditLogs.GET, { cookies })).status).toBe(403);
  });

  it('lists the newest first, in pages', async () => {
    const cookies = await signIn();
    for (const target of ['one', 'two', 'three']) await AuditLogService.record({ action: 'SIGN_OUT', target });
    const page = async (n: number) => (await call(auditLogs.GET, { cookies, query: `?page=${n}&limit=2` })).json();
    const [first, second] = [await page(1), await page(2)];
    expect(first.total).toBe(3);
    expect(first.items.map((row: { target: string }) => row.target)).toEqual(['three', 'two']);
    expect(second.items.map((row: { target: string }) => row.target)).toEqual(['one']);
    expect((await call(auditLogs.GET, { cookies, query: '?limit=1000' })).status).toBe(400);
  });
});
