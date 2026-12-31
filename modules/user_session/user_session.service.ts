import 'server-only';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { MoreThan, type EntityManager } from 'typeorm';
import { AppError } from '@/libs/app-error';
import { hashToken, randomToken } from '@/libs/crypto';
import { serverEnv } from '@/libs/env.server';
import { systemRepository } from '@/libs/typeorm';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import AuthMessages from '@/modules/auth/auth.messages';
import { SafeUserSchema, type SafeUser } from '@/modules/user/user.types';
import { UserSession } from './entities/UserSession';
import { SafeUserSessionSchema, type SafeUserSession } from './user_session.types';

export const ACCESS_TOKEN_SECONDS = 60 * 60;
export const REFRESH_TOKEN_SECONDS = 7 * 24 * 60 * 60;
/** A session from the other site is not prolonged: after a working day that site is asked again, usually without a page. It tells nobody when it takes a role away. */
export const SSO_SESSION_SECONDS = 8 * 60 * 60;
/** Two tabs that refresh together both send the same token; within this time the later one is not a theft. */
export const ROTATION_GRACE_MS = 30_000;

export type TokenPair = { accessToken: string; refreshToken: string };

export default class UserSessionService {
  /** Its signature says which session a refresh token belonged to, also when it is long out of use and stored nowhere. */
  private static signed(text: string): string {
    return `${text}.${createHmac('sha256', serverEnv().ACCESS_TOKEN_SECRET).update(`refresh token ${text}`).digest('base64url')}`;
  }
  private static sessionOf(refreshToken: string): string | null {
    const [userSessionId = '', random = ''] = refreshToken.split('.');
    const [given, right] = [refreshToken, this.signed(`${userSessionId}.${random}`)].map((text) => Buffer.from(text)) as [Buffer, Buffer];
    return given.length === right.length && timingSafeEqual(given, right) ? userSessionId : null;
  }

  private static issueTokens(userId: string, userSessionId: string): TokenPair {
    const accessToken = jwt.sign({ userId }, serverEnv().ACCESS_TOKEN_SECRET, {
      algorithm: 'HS256',
      expiresIn: ACCESS_TOKEN_SECONDS,
      jwtid: randomToken(),
    });
    return { accessToken, refreshToken: this.signed(`${userSessionId}.${randomToken()}`) };
  }

  static async create(userId: string, sso: { sessionId: string; roles: string[] } | null = null, manager?: EntityManager): Promise<TokenPair> {
    const userSessionId = randomUUID();
    const tokens = this.issueTokens(userId, userSessionId);
    await (manager ? manager.getRepository(UserSession) : await systemRepository(UserSession)).insert({
      userSessionId,
      userId,
      accessToken: hashToken(tokens.accessToken),
      refreshToken: hashToken(tokens.refreshToken),
      ssoSessionId: sso?.sessionId ?? null,
      ssoRoles: sso?.roles ?? null,
      expiresAt: new Date(Date.now() + (sso ? SSO_SESSION_SECONDS : REFRESH_TOKEN_SECONDS) * 1000),
    });
    return tokens;
  }

  static async authenticate(accessToken: string | undefined): Promise<{ user: SafeUser; session: SafeUserSession }> {
    if (!accessToken) throw new AppError(AuthMessages.UNAUTHORIZED, 401);
    try {
      jwt.verify(accessToken, serverEnv().ACCESS_TOKEN_SECRET, { algorithms: ['HS256'] });
    } catch {
      throw new AppError(AuthMessages.UNAUTHORIZED, 401);
    }
    const session = await (await systemRepository(UserSession)).findOne({
      where: { accessToken: hashToken(accessToken), sessionStatus: 'ACTIVE', expiresAt: MoreThan(new Date()) },
      relations: { user: true },
    });
    if (!session || session.user.userStatus !== 'ACTIVE') throw new AppError(AuthMessages.UNAUTHORIZED, 401);
    return { user: SafeUserSchema.parse(session.user), session: SafeUserSessionSchema.parse(session) };
  }

  /** Replaces both tokens. `null` means that another tab has just done it and the browser already holds the new pair. */
  static async rotate(refreshToken: string | undefined): Promise<TokenPair | null> {
    if (!refreshToken) throw new AppError(AuthMessages.SESSION_ENDED, 401);
    const repository = await systemRepository(UserSession);
    const hashed = hashToken(refreshToken);
    const session = await repository.findOne({
      where: { refreshToken: hashed, sessionStatus: 'ACTIVE' },
      relations: { user: true },
    });
    if (!session) return this.handleOldToken(refreshToken);
    if (session.expiresAt <= new Date() || session.user.userStatus !== 'ACTIVE') {
      throw new AppError(AuthMessages.SESSION_ENDED, 401);
    }

    const tokens = this.issueTokens(session.userId, session.userSessionId);
    // The old hash is part of the condition, so of two simultaneous refreshes exactly one wins.
    const { affected } = await repository.update(
      { userSessionId: session.userSessionId, refreshToken: hashed, sessionStatus: 'ACTIVE' },
      {
        accessToken: hashToken(tokens.accessToken),
        refreshToken: hashToken(tokens.refreshToken),
        previousRefreshToken: hashed,
        rotatedAt: new Date(),
        expiresAt: session.ssoSessionId ? session.expiresAt : new Date(Date.now() + REFRESH_TOKEN_SECONDS * 1000),
      },
    );
    return affected ? tokens : this.handleOldToken(refreshToken);
  }

  private static async handleOldToken(refreshToken: string): Promise<null> {
    const repository = await systemRepository(UserSession);
    const userSessionId = this.sessionOf(refreshToken);
    const session = await repository.findOneBy(userSessionId ? { userSessionId, sessionStatus: 'ACTIVE' } : { previousRefreshToken: hashToken(refreshToken), sessionStatus: 'ACTIVE' });
    if (!session) throw new AppError(AuthMessages.SESSION_ENDED, 401);
    if (session.rotatedAt && Date.now() - session.rotatedAt.getTime() <= ROTATION_GRACE_MS) return null;
    await repository.update({ userSessionId: session.userSessionId }, { sessionStatus: 'REVOKED' });
    await AuditLogService.record({
      userId: session.userId,
      action: 'SESSION_REUSED',
      target: session.userSessionId,
      detail: 'An old refresh token was used again; the session was closed',
    });
    throw new AppError(AuthMessages.SESSION_ENDED, 401);
  }

  /** The other site says that a session there has ended. Returns whose sessions ended here. */
  static async revokeBySso(which: { sessionId: string } | { issuer: string; subject: string }, manager?: EntityManager): Promise<string[]> {
    const repository = manager ? manager.getRepository(UserSession) : await systemRepository(UserSession);
    const sessions = await repository.findBy({ sessionStatus: 'ACTIVE', ...('sessionId' in which ? { ssoSessionId: which.sessionId } : { user: { ssoIssuer: which.issuer, ssoSubject: which.subject } }) });
    if (sessions.length > 0) await repository.update(sessions.map(({ userSessionId }) => userSessionId), { sessionStatus: 'REVOKED' });
    return [...new Set(sessions.map(({ userId }) => userId))];
  }

  /** Accepts either token, because the access token has often expired by the time someone signs out. Also an old one: somebody else may have renewed it. */
  static async revoke(tokens: Partial<TokenPair>): Promise<string | null> {
    const userSessionId = tokens.refreshToken ? this.sessionOf(tokens.refreshToken) : null;
    const where = [
      ...(userSessionId ? [{ userSessionId }] : []),
      ...(tokens.accessToken ? [{ accessToken: hashToken(tokens.accessToken) }] : []),
      ...(tokens.refreshToken ? [{ refreshToken: hashToken(tokens.refreshToken) }, { previousRefreshToken: hashToken(tokens.refreshToken) }] : []),
    ];
    if (where.length === 0) return null;
    const repository = await systemRepository(UserSession);
    const session = await repository.findOne({ where });
    if (!session || session.sessionStatus !== 'ACTIVE') return null;
    await repository.update({ userSessionId: session.userSessionId }, { sessionStatus: 'REVOKED' });
    return session.userId;
  }
}
