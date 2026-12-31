import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as me from '@/app/api/auth/me/route';
import * as refresh from '@/app/api/auth/refresh/route';
import * as callback from '@/app/api/auth/sso/callback/route';
import * as signOut from '@/app/api/auth/sso/logout/route';
import * as start from '@/app/api/auth/sso/route';
import * as roles from '@/app/api/sso-roles/route';
import * as role from '@/app/api/sso-roles/[name]/route';
import { systemRepository } from '@/libs/typeorm';
import ApiKeyService from '@/modules/api_key/api_key.service';
import { AuditLog } from '@/modules/audit_log/entities/AuditLog';
import { SsoRole } from '@/modules/sso/entities/SsoRole';
import { SSO_LOGOUT_EVENT } from '@/modules/sso/sso.types';
import { User } from '@/modules/user/entities/User';
import { SSO_SESSION_SECONDS } from '@/modules/user_session/user_session.service';
import { testAddress } from './integration-env';
import { SsoServer } from './sso-server';

const sso = new SsoServer(testAddress('88'), 'kui-watcher', 'a-secret');
const PERSON = { sub: 'person-1', sid: 'session-1', name: 'Owner', roles: ['administrators'] };
// Read at the first use of the settings, which is later than this.
Object.assign(process.env, {
  SSO_ISSUER: sso.issuer, SSO_CLIENT_ID: sso.clientId, SSO_CLIENT_SECRET: 'a-secret',
  SSO_REDIRECT_URI: 'https://panel.example.com:8443/api/auth/sso/callback',
});

type Cookies = Record<string, string>;
const setCookies = (response: Response): Cookies => Object.fromEntries(response.headers.getSetCookie().map((line) => line.split(';')[0]!.split('=') as [string, string]));
const request = (path: string, { cookies = {}, address = '203.0.113.9', ...init }: { cookies?: Cookies; address?: string; method?: string; body?: BodyInit } = {}) =>
  new NextRequest(`https://panel.example.com${path}`, { ...init, headers: { 'x-forwarded-for': address, cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') } });

async function leave(next = '') {
  const response = await start.GET(request(`/api/auth/sso${next}`));
  expect(response.status).toBe(303);
  return { response, url: response.headers.get('location')!, cookies: setCookies(response) };
}
const comeBack = (query: URLSearchParams, cookies: Cookies) => callback.GET(request(`/api/auth/sso/callback?${query}`, { cookies }));
async function signIn(next = '') {
  const { url, cookies } = await leave(next);
  const response = await comeBack(sso.agree(url), cookies);
  return { response, where: response.headers.get('location'), cookies: setCookies(response) };
}
const statusOf = async (cookies: Cookies) => (await me.GET(request('/', { cookies }))).status;
const tell = (token: string) => signOut.POST(request('/api/auth/sso/logout', { method: 'POST', body: new URLSearchParams({ logout_token: token }) }));
const users = async () => (await systemRepository(User)).find();

beforeAll(() => sso.start());
afterAll(() => sso.stop());
beforeEach(async () => { (globalThis as { ssoEnded?: Map<string, number> }).ssoEnded?.clear(); await (await systemRepository(SsoRole)).insert({ name: 'administrators', isAccepted: true }); sso.person = { ...PERSON }; sso.forge = () => ({}); });

describe('signing in through the other site', () => {
  it('makes an account the first time and knows it afterwards, also under another name', async () => {
    const first = await signIn('?next=/sites');
    expect(first.where).toBe('https://panel.example.com/sites');
    expect(await statusOf(first.cookies)).toBe(200);
    for (const line of first.response.headers.getSetCookie().filter((cookie) => /^(access|refresh)Token/.test(cookie))) expect(line).toMatch(/HttpOnly.*SameSite=strict/i);
    sso.person = { ...PERSON, name: 'New name', sid: 'session-2' };
    expect((await signIn()).where).toBe('https://panel.example.com/');
    expect(await users()).toMatchObject([{ name: 'New name', ssoIssuer: sso.issuer, ssoSubject: 'person-1', userRole: 'ADMIN' }]);
    expect((await (await systemRepository(AuditLog)).find()).map(({ action }) => action).sort()).toEqual(['SIGN_IN', 'SIGN_IN', 'USER_CREATED']);
  });

  it('sends the challenge and never the secrets, and leads nowhere else afterwards', async () => {
    const { response, url } = await leave('?next=https://evil.example/');
    expect(Object.fromEntries(new URL(url).searchParams)).toMatchObject({ client_id: 'kui-watcher', response_type: 'code', code_challenge_method: 'S256', scope: 'openid profile roles', redirect_uri: process.env.SSO_REDIRECT_URI });
    expect(response.headers.getSetCookie()[0]).toMatch(/HttpOnly.*SameSite=lax/i);
    expect(url).not.toContain('a-secret');
    expect((await signIn('?next=//evil.example')).where).toBe('https://panel.example.com/');
  });

  it('does without a name, and never takes one person for another of the same name', async () => {
    await signIn();
    sso.person = { ...PERSON, sub: 'person-2', sid: 'session-2' };
    await signIn();
    sso.person = { ...PERSON, sub: 'person-3', sid: 'session-3', name: undefined };
    expect(await statusOf((await signIn()).cookies)).toBe(200);
    sso.person = { ...PERSON, sub: 'person-4', sid: 'session-4', name: undefined, username: 'ada' };
    await signIn();
    expect((await users()).map(({ name, ssoSubject }) => `${ssoSubject} ${name}`).sort()).toEqual(['person-1 Owner', 'person-2 Owner', `person-3 Account on ${new URL(sso.issuer).host}`, 'person-4 ada']);
  });

  it('makes one account of two tabs that come back together', async () => {
    const tabs = [await leave(), await leave()];
    const answers = await Promise.all(tabs.map(({ url, cookies }) => comeBack(sso.agree(url), cookies)));
    expect(answers.map(({ headers }) => headers.get('location'))).toEqual(['https://panel.example.com/', 'https://panel.example.com/']);
    expect(await users()).toHaveLength(1);
  });

  it.each([
    ['without the role', { roles: ['editor'] }, 'ROLE'], ['without any role', { roles: undefined }, 'ROLE'],
    ['with a role that only looks alike', { roles: ['Administrators', 'administrators2', ' administrators'] }, 'ROLE'],
    ['without a session', { sid: undefined }, 'FAILED'],
  ])('refuses a person %s', async (_what, change, failure) => {
    sso.person = { ...PERSON, ...change };
    const { where, cookies } = await signIn();
    expect(where).toBe(`https://panel.example.com/login?sso=${failure}`);
    expect(cookies.accessToken).toBeUndefined();
    expect(await users()).toEqual([]);
  });

  it('refuses a disabled account', async () => {
    const { cookies } = await signIn();
    await (await systemRepository(User)).update({ ssoSubject: 'person-1' }, { userStatus: 'DISABLED' });
    expect((await signIn()).where).toMatch(/DENIED$/);
    expect(await statusOf(cookies)).toBe(401);
  });

  it('believes no token that was changed, is old, or was meant for someone else', async () => {
    const other = SsoServer.newKey();
    const forgeries: Record<string, SsoServer['forge']> = {
      'signed with another key': (claims) => ({ claims, key: { ...other, kid: sso.key.kid } }),
      'another issuer': (claims) => ({ claims: { ...claims, iss: 'https://evil.example' } }),
      'another app': (claims) => ({ claims: { ...claims, aud: 'other-app' } }),
      'too old': (claims) => ({ claims: { ...claims, exp: Math.floor(Date.now() / 1000) - 120 } }),
      'another sign-in': (claims) => ({ claims: { ...claims, nonce: 'other' } }),
      'a sign-out token': (claims) => ({ claims, header: { typ: 'logout+jwt' } }),
    };
    for (const [what, forge] of Object.entries(forgeries)) {
      sso.forge = forge;
      expect((await signIn()).where, what).toMatch(/\?sso=FAILED$/);
    }
    expect(await users()).toEqual([]);
  });

  it('takes an answer only once, only in the same browser and only from the right site', async () => {
    const { url, cookies } = await leave();
    const answer = sso.agree(url);
    expect((await comeBack(answer, {})).headers.get('location')).toMatch(/EXPIRED$/);
    expect((await comeBack(answer, (await leave()).cookies)).headers.get('location')).toMatch(/EXPIRED$/);
    expect((await comeBack(answer, cookies)).headers.get('location')).toBe('https://panel.example.com/');
    expect((await comeBack(answer, cookies)).headers.get('location')).toMatch(/EXPIRED$/);

    const second = await leave();
    const wrongSite = sso.agree(second.url);
    wrongSite.set('iss', 'https://evil.example');
    expect((await comeBack(wrongSite, second.cookies)).headers.get('location')).toMatch(/EXPIRED$/);
    const third = await leave();
    const refusal = new URLSearchParams({ error: 'access_denied', state: new URL(third.url).searchParams.get('state')!, iss: sso.issuer });
    expect((await comeBack(refusal, third.cookies)).headers.get('location')).toMatch(/DENIED$/);
  });
});

describe('the roles that may enter', () => {
  const list = async (cookies: Cookies) => (await (await roles.GET(request('/', { cookies }))).json()).items.map((item: { name: string; isAccepted: boolean }) => `${item.name} ${item.isAccepted}`);
  const add = async (cookies: Cookies, name: string) => (await roles.POST(request('/', { method: 'POST', cookies, body: JSON.stringify({ name }) }))).status;
  const at = (name: string) => ({ params: Promise.resolve({ name }) });
  const set = async (cookies: Cookies, name: string, isAccepted: boolean) => (await role.PATCH(request('/', { method: 'PATCH', cookies, body: JSON.stringify({ isAccepted }) }), at(name))).status;
  const remove = async (cookies: Cookies, name: string) => (await role.DELETE(request('/', { method: 'DELETE', cookies }), at(name))).status;
  const other = { ...PERSON, sub: 'person-2', sid: 'session-2', name: 'Other', roles: ['editor', 'not a name!'] };

  it('are listed when someone comes with them, and open the panel once accepted', async () => {
    const { cookies } = await signIn();
    sso.person = other;
    expect((await signIn()).where).toMatch(/\?sso=ROLE$/);
    expect(await list(cookies)).toEqual(['administrators true', 'editor false']);
    const refusal = await (await systemRepository(AuditLog)).findOneByOrFail({ action: 'SIGN_IN_FAILED' });
    expect(refusal).toMatchObject({ target: 'Other', detail: expect.stringContaining('roles: editor') });

    expect(await set(cookies, 'editor', true)).toBe(200);
    const editor = await signIn();
    expect(await statusOf(editor.cookies)).toBe(200);

    // Refused again: signed out at once, and the owner is not.
    expect(await set(cookies, 'editor', false)).toBe(200);
    expect([await statusOf(editor.cookies), await statusOf(cookies)]).toEqual([401, 200]);
    expect((await refresh.POST(request('/', { method: 'POST', cookies: editor.cookies }))).status).toBe(401);
    expect((await signIn()).where).toMatch(/\?sso=ROLE$/);
  });

  it('keep whoever has another accepted one', async () => {
    const { cookies } = await signIn();
    await add(cookies, 'editor');
    sso.person = { ...other, roles: ['editor', 'administrators'] };
    const both = await signIn();
    expect(await set(cookies, 'editor', false)).toBe(200);
    expect(await statusOf(both.cookies)).toBe(200);
  });

  it('never lock out everyone or the person who changes them', async () => {
    const { cookies } = await signIn();
    expect(await set(cookies, 'administrators', false)).toBe(409);
    expect(await add(cookies, 'owners')).toBe(201);
    expect(await set(cookies, 'administrators', false)).toBe(409);
    expect(await remove(cookies, 'administrators')).toBe(409);
    expect(await statusOf(cookies)).toBe(200);
    // Two at once must not leave none.
    sso.person = { ...PERSON, sid: 'session-3', roles: ['administrators', 'owners'] };
    const owner = (await signIn()).cookies;
    expect((await Promise.all([set(owner, 'administrators', false), set(owner, 'owners', false)])).sort()).toEqual([200, 409]);
    expect((await list(owner)).filter((line: string) => line.endsWith('true'))).toHaveLength(1);
  });

  it('can be typed, removed and are checked', async () => {
    const { cookies } = await signIn();
    expect(await add(cookies, 'not a name!')).toBe(400);
    expect(await add(cookies, ' owners ')).toBe(201);
    expect(await set(cookies, 'owners', false)).toBe(200);
    expect(await remove(cookies, 'owners')).toBe(200);
    expect(await list(cookies)).toEqual(['administrators true']);
    expect([await add({}, 'editor'), await set({}, 'editor', true), await remove({}, 'administrators')]).toEqual([401, 401, 401]);
  });
});

describe('the end of a session', () => {
  it('comes with the message of the other site, for that session only', async () => {
    const one = await signIn();
    sso.person = { ...PERSON, sid: 'session-2' };
    const two = await signIn();
    const events = { [SSO_LOGOUT_EVENT]: {} };
    const typ = { typ: 'logout+jwt' };
    for (const bad of [sso.sign({ sid: 'session-1', events }), sso.sign({ sid: 'session-1' }, undefined, typ), sso.sign({ sid: 'session-1', events, nonce: 'x' }, undefined, typ), sso.sign({ sid: 'session-1', events }, { ...SsoServer.newKey(), kid: sso.key.kid }, typ), 'x']) {
      expect((await tell(bad)).status).toBe(400);
    }
    expect(await statusOf(one.cookies)).toBe(200);
    expect((await tell(sso.sign({ sub: 'person-1', sid: 'session-1', events }, undefined, typ))).status).toBe(200);
    expect([await statusOf(one.cookies), await statusOf(two.cookies)]).toEqual([401, 200]);
    expect((await refresh.POST(request('/', { method: 'POST', cookies: one.cookies }))).status).toBe(401);
  });

  it('comes for every session of a person when the message names only the person, also for a sign-in that is on its way', async () => {
    const one = await signIn();
    sso.person = { ...PERSON, sid: 'session-2' };
    const two = await signIn();
    sso.person = { ...PERSON, sub: 'person-2', sid: 'session-3' };
    const other = await signIn();
    const end = (claims: object) => tell(sso.sign({ ...claims, events: { [SSO_LOGOUT_EVENT]: {} } }, undefined, { typ: 'logout+jwt' }));
    expect((await end({})).status).toBe(400);
    expect((await end({ sub: 'person-1' })).status).toBe(200);
    expect(await Promise.all([one, two, other].map(({ cookies }) => statusOf(cookies)))).toEqual([401, 401, 200]);
    // The message came before the session was made here.
    sso.person = { ...PERSON, sub: 'person-3', sid: 'session-4' };
    const { url, cookies } = await leave();
    const answer = sso.agree(url);
    await end({ sid: 'session-4' });
    expect((await comeBack(answer, cookies)).headers.get('location')).toMatch(/EXPIRED$/);
  });

  it('is asked for with a short message only', async () => {
    const long = await signOut.POST(request('/api/auth/sso/logout', { method: 'POST', body: `logout_token=${'x'.repeat(40_000)}` }));
    expect(long.status).toBe(413);
  });

  it('comes after eight hours, however busy it was', async () => {
    let { cookies } = await signIn();
    cookies = setCookies(await refresh.POST(request('/', { method: 'POST', cookies })));
    expect(await statusOf(cookies)).toBe(200);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + (SSO_SESSION_SECONDS + 5) * 1000 });
    try {
      expect((await refresh.POST(request('/', { method: 'POST', cookies }))).status).toBe(401);
      expect(await statusOf(cookies)).toBe(401);
    } finally { vi.useRealTimers(); }
  });
});

it('a key for programs ends with the role of the person who made it, and sleeps when they stay away', async () => {
  await signIn();
  const [user] = await users();
  const { key } = await ApiKeyService.add({ name: 'Reader', scope: 'READ' }, user!.userId);
  const opens = () => ApiKeyService.authenticate(`Bearer ${key}`, 'GET', '/api/watches').then(() => true, () => false);
  expect(await opens()).toBe(true);
  // The other site takes the role away and tells nobody; the next try to come in shows it.
  sso.person = { ...PERSON, sid: 'session-2', roles: ['editor'] };
  expect((await signIn()).where).toMatch(/\?sso=ROLE$/);
  expect(await opens()).toBe(false);
  sso.person = { ...PERSON, sid: 'session-3' };
  const { cookies } = await signIn();
  expect([await opens(), await statusOf(cookies)]).toEqual([true, 200]);
  await (await systemRepository(User)).update({ userId: user!.userId }, { ssoSeenAt: new Date(Date.now() - 91 * 86_400_000) });
  expect(await opens()).toBe(false);
  await signIn();
  await (await systemRepository(SsoRole)).update({ name: 'administrators' }, { isAccepted: false });
  expect(await opens()).toBe(false);
});

it('fetches new keys when they were changed, but not for every token', async () => {
  await signIn();
  const before = sso.keyRequests;
  await signIn();
  expect(sso.keyRequests).toBe(before);
  sso.key = SsoServer.newKey();
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 11_000 });
  try { expect((await signIn()).where).toBe('https://panel.example.com/'); } finally { vi.useRealTimers(); }
  expect(sso.keyRequests).toBe(before + 1);
});
