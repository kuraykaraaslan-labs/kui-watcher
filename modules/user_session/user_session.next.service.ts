import 'server-only';
import type { NextRequest, NextResponse } from 'next/server';
import { AppError } from '@/libs/app-error';
import { serverEnv } from '@/libs/env.server';
import ApiKeyService from '@/modules/api_key/api_key.service';
import AuthMessages from '@/modules/auth/auth.messages';
import { SafeUserSchema, type SafeUser } from '@/modules/user/user.types';
import UserSessionService, { ACCESS_TOKEN_SECONDS, REFRESH_TOKEN_SECONDS, type TokenPair } from './user_session.service';
import type { SafeUserSession } from './user_session.types';

/** The part of the session service that knows about Next.js requests and cookies. */
export default class UserSessionNextService {
  static authenticateUserByRequest(request: NextRequest): Promise<{ user: SafeUser; session: SafeUserSession }> {
    return UserSessionService.authenticate(request.cookies.get('accessToken')?.value);
  }

  /**
   * 401 without a session, 403 for an account that is not ADMIN. A program shows a key in place of a session; with a key
   * the cookies do not count, so that a request is never allowed more than its key.
   */
  static async authenticateAdminByRequest(request: NextRequest): Promise<{ user: SafeUser; session: Pick<SafeUserSession, 'userId' | 'userSessionId'>; isKey: boolean }> {
    const header = request.headers.get('authorization');
    if (header !== null) {
      const { user, userId, apiKeyId } = await ApiKeyService.authenticate(header, request.method, request.nextUrl.pathname);
      return { user: SafeUserSchema.parse(user), session: { userId, userSessionId: apiKeyId }, isKey: true };
    }
    const auth = await this.authenticateUserByRequest(request);
    if (auth.user.userRole !== 'ADMIN') throw new AppError(AuthMessages.FORBIDDEN, 403);
    return { ...auth, isKey: false };
  }

  static readTokens(request: NextRequest): Partial<TokenPair> {
    return {
      accessToken: request.cookies.get('accessToken')?.value,
      refreshToken: request.cookies.get('refreshToken')?.value,
    };
  }

  static setCookies(response: NextResponse, tokens: TokenPair): void {
    const flags = this.cookieFlags();
    response.cookies.set('accessToken', tokens.accessToken, { ...flags, maxAge: ACCESS_TOKEN_SECONDS });
    response.cookies.set('refreshToken', tokens.refreshToken, { ...flags, maxAge: REFRESH_TOKEN_SECONDS });
  }

  static clearCookies(response: NextResponse): void {
    const flags = this.cookieFlags();
    response.cookies.set('accessToken', '', { ...flags, maxAge: 0 });
    response.cookies.set('refreshToken', '', { ...flags, maxAge: 0 });
  }

  private static cookieFlags() {
    return { httpOnly: true, secure: serverEnv().NODE_ENV === 'production', sameSite: 'strict', path: '/' } as const;
  }
}
