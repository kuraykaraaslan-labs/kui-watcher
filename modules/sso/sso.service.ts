import 'server-only';
import { createHash } from 'node:crypto';
import { MoreThan, type EntityManager } from 'typeorm';
import { hashToken, randomToken } from '@/libs/crypto';
import { logger } from '@/libs/logger';
import { systemDataSource, systemRepository } from '@/libs/typeorm';
import { safeNextPath } from '@/libs/utils/safe-next-path';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import { User } from '@/modules/user/entities/User';
import UserSessionService, { type TokenPair } from '@/modules/user_session/user_session.service';
import { SsoAttempt } from './entities/SsoAttempt';
import { exchangeCode, readToken, requireSso } from './sso.client';
import type { FinishSsoInput } from './sso.dto';
import SsoRoleService from './sso.role.service';
import { SsoAttemptSchema, SsoClaimsSchema, SsoLogoutSchema, type SsoAttempt as SsoAttemptData, type SsoClaims, type SsoFailure } from './sso.types';

/** Not `email`: the panel does not need the address, and the other site would ask people to confirm it first. */
const SCOPE = 'openid profile roles';
/** How long someone may take to sign in at the other site. */
export const SSO_ATTEMPT_SECONDS = 900;

/** Sessions and persons that ended there a short time ago, for a sign-in that is still on its way. On the process, as Next.js may load this file twice. */
const ENDED_FOR_SECONDS = 600;
const shared = globalThis as typeof globalThis & { ssoEnded?: Map<string, number> };
const ended = (shared.ssoEnded ??= new Map());

export type SsoResult = { tokens: TokenPair; next: string } | { failure: SsoFailure };

/** Sign-in with an account of another site: OpenID Connect, authorization code with PKCE. That site alone asks for the password and the second step. */
export default class SsoService {
  /** `id` belongs in a cookie of this browser, so that nobody can make someone else finish their sign-in. */
  static async start(next: string | undefined): Promise<{ id: string; url: string }> {
    const { issuer, clientId, redirectUri } = requireSso();
    const id = randomToken();
    const attempt: SsoAttemptData = { state: randomToken(), nonce: randomToken(), verifier: randomToken(), next: safeNextPath(next ?? null) };
    const repository = await systemRepository(SsoAttempt);
    await repository.createQueryBuilder().delete().where('"expiresAt" < now()').execute();
    await repository.insert({ idHash: hashToken(id), data: attempt, expiresAt: new Date(Date.now() + SSO_ATTEMPT_SECONDS * 1000) });
    const query = new URLSearchParams({
      client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPE, state: attempt.state, nonce: attempt.nonce,
      code_challenge: createHash('sha256').update(attempt.verifier).digest('base64url'), code_challenge_method: 'S256',
    });
    return { id, url: `${issuer}/sso/authorize?${query}` };
  }

  static async finish(id: string | undefined, { state, iss, code, error }: FinishSsoInput): Promise<SsoResult> {
    const { issuer } = requireSso();
    // Read and removed in one step: each attempt can be finished once.
    const attempt = id ? await this.take(id) : null;
    if (!attempt || state !== attempt.state || iss !== issuer) return { failure: 'EXPIRED' };
    if (error === 'access_denied') return this.refuse('DENIED', 'unknown');
    if (error || !code) {
      logger.warn('The other site refused a sign-in', error);
      return { failure: 'FAILED' };
    }

    let claims: SsoClaims;
    try {
      claims = SsoClaimsSchema.parse(await exchangeCode(code, attempt.verifier));
      if (claims.nonce !== attempt.nonce) throw new Error('The token belongs to another sign-in');
    } catch (problem) {
      logger.error('A sign-in through the other site failed', problem);
      return { failure: 'FAILED' };
    }
    const name = claims.name || claims.username || claims.preferred_username || `Account on ${new URL(issuer).host}`;
    await SsoRoleService.note(claims.roles);
    const made = await this.enter(issuer, claims, name);
    if (typeof made === 'string') return this.refuse(made, name, made === 'ROLE' ? claims.roles : []);
    return { tokens: made, next: attempt.next };
  }

  /** The role, the account and the session in one step, so that nothing is taken away in between. */
  private static async enter(issuer: string, claims: SsoClaims, name: string): Promise<TokenPair | 'ROLE' | 'DENIED' | 'EXPIRED'> {
    return (await systemDataSource()).transaction(async (manager) => {
      const isAccepted = await SsoRoleService.mayEnter(manager, claims.roles);
      const user = await this.userOf(manager, issuer, claims, name, isAccepted);
      if (!isAccepted) return 'ROLE';
      if (!user) return 'DENIED';
      const tokens = await UserSessionService.create(user.userId, { sessionId: claims.sid, roles: claims.roles }, manager);
      // The other site may have ended the session while we were at work here.
      if (this.hasEnded(claims)) { await UserSessionService.revokeBySso({ sessionId: claims.sid }, manager); return 'EXPIRED'; }
      await AuditLogService.record({ userId: user.userId, action: 'SIGN_IN', target: user.name, detail: `Through ${new URL(issuer).host}` }, manager);
      return tokens;
    });
  }

  private static hasEnded({ sid, sub, iat }: SsoClaims): boolean {
    const at = ended.get(`person ${sub}`);
    return ended.has(`session ${sid}`) || (at !== undefined && (iat ?? 0) <= at);
  }

  private static remember(what: string, at: number): void {
    const now = Date.now() / 1000;
    for (const [key, since] of ended) if (now - since > ENDED_FOR_SECONDS) ended.delete(key);
    ended.set(what, at);
  }

  private static async take(id: string): Promise<SsoAttemptData | null> {
    const { raw } = await (await systemRepository(SsoAttempt)).createQueryBuilder().delete().where({ idHash: hashToken(id), expiresAt: MoreThan(new Date()) }).returning('"data"').execute();
    const [row] = raw as { data: unknown }[];
    return row ? SsoAttemptSchema.parse(row.data) : null;
  }

  /** A message of the other site's server: someone signed out there, or lost access. */
  static async signedOut(token: string): Promise<void> {
    const { sid, sub, iat = Date.now() / 1000 } = SsoLogoutSchema.parse(await readToken(token, 'logout+jwt'));
    const { issuer } = requireSso();
    this.remember(sid ? `session ${sid}` : `person ${sub!}`, iat);
    for (const userId of await UserSessionService.revokeBySso(sid ? { sessionId: sid } : { issuer, subject: sub! })) {
      await AuditLogService.record({ userId, action: 'SIGN_OUT', target: userId, detail: `Signed out at ${new URL(issuer).host}` });
    }
  }

  private static async refuse(failure: SsoFailure, target: string, roles: string[] = []): Promise<SsoResult> {
    await AuditLogService.record({ action: 'SIGN_IN_FAILED', target, detail: `Through ${new URL(requireSso().issuer).host}: ${failure}${roles.length > 0 ? `, roles: ${roles.join(', ')}` : ''}`.slice(0, 500) });
    return { failure };
  }

  /**
   * Known by issuer and subject, and made at the first sign-in. Null: this account was disabled here, or has no role yet.
   * The roles are kept also when they are refused: then the keys of this person and the other sessions end as well.
   */
  private static async userOf(manager: EntityManager, ssoIssuer: string, { sub: ssoSubject, roles: ssoRoles }: SsoClaims, name: string, isAccepted: boolean): Promise<User | null> {
    // Two tabs that sign in for the first time together must not make two accounts.
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`sso:${ssoIssuer}`]);
    const known = await manager.findOneBy(User, { ssoIssuer, ssoSubject });
    const seen = { name, ssoRoles, ssoSeenAt: new Date() };
    if (known) {
      if (!isAccepted) await UserSessionService.revokeBySso({ issuer: ssoIssuer, subject: ssoSubject }, manager);
      const user = await manager.save(User, { ...known, ...seen });
      return user.userStatus === 'ACTIVE' && user.userRole === 'ADMIN' ? user : null;
    }
    if (!isAccepted) return null;
    const user = await manager.save(User, manager.create(User, { ...seen, ssoIssuer, ssoSubject, userRole: 'ADMIN', userStatus: 'ACTIVE' }));
    await AuditLogService.record({ userId: user.userId, action: 'USER_CREATED', target: name, detail: `Through ${new URL(ssoIssuer).host}` }, manager);
    return user;
  }
}
