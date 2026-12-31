import 'server-only';
import { createHash } from 'node:crypto';
import { MoreThan } from 'typeorm';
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
    if (!(await SsoRoleService.mayEnter(claims.roles))) return this.refuse('ROLE', name, claims.roles);
    const user = await this.userOf(issuer, claims.sub, name);
    if (!user) return this.refuse('DENIED', name);

    const tokens = await UserSessionService.create(user.userId, { sessionId: claims.sid, roles: claims.roles });
    await AuditLogService.record({ userId: user.userId, action: 'SIGN_IN', target: user.name, detail: `Through ${new URL(issuer).host}` });
    return { tokens, next: attempt.next };
  }

  private static async take(id: string): Promise<SsoAttemptData | null> {
    const { raw } = await (await systemRepository(SsoAttempt)).createQueryBuilder().delete().where({ idHash: hashToken(id), expiresAt: MoreThan(new Date()) }).returning('"data"').execute();
    const [row] = raw as { data: unknown }[];
    return row ? SsoAttemptSchema.parse(row.data) : null;
  }

  /** A message of the other site's server: someone signed out there, or lost access. */
  static async signedOut(token: string): Promise<void> {
    const { sid } = SsoLogoutSchema.parse(await readToken(token, 'logout+jwt'));
    for (const userId of await UserSessionService.revokeBySso(sid)) {
      await AuditLogService.record({ userId, action: 'SIGN_OUT', target: userId, detail: `Signed out at ${new URL(requireSso().issuer).host}` });
    }
  }

  private static async refuse(failure: SsoFailure, target: string, roles: string[] = []): Promise<SsoResult> {
    await AuditLogService.record({ action: 'SIGN_IN_FAILED', target, detail: `Through ${new URL(requireSso().issuer).host}: ${failure}${roles.length > 0 ? `, roles: ${roles.join(', ')}` : ''}`.slice(0, 500) });
    return { failure };
  }

  /** Known by issuer and subject, and made at the first sign-in. Null: this account was disabled here. */
  private static async userOf(ssoIssuer: string, ssoSubject: string, name: string): Promise<User | null> {
    return (await systemDataSource()).transaction(async (manager) => {
      // Two tabs that sign in for the first time together must not make two accounts.
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`sso:${ssoIssuer}`]);
      const known = await manager.findOneBy(User, { ssoIssuer, ssoSubject });
      if (known) return known.userStatus === 'ACTIVE' && known.userRole === 'ADMIN' ? manager.save(User, { ...known, name }) : null;
      const user = await manager.save(User, manager.create(User, { name, ssoIssuer, ssoSubject, userRole: 'ADMIN', userStatus: 'ACTIVE' }));
      await AuditLogService.record({ userId: user.userId, action: 'USER_CREATED', target: name, detail: `Through ${new URL(ssoIssuer).host}` }, manager);
      return user;
    });
  }
}
