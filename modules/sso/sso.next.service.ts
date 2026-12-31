import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { serverEnv } from '@/libs/env.server';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';
import { SSO_ATTEMPT_SECONDS, type SsoResult } from './sso.service';

const COOKIE = 'ssoAttempt';
const COOKIE_PATH = '/system/api/auth/sso';

/** The part that knows about cookies and redirects. */
export default class SsoNextService {
  static attemptOf(request: NextRequest): string | undefined { return request.cookies.get(COOKIE)?.value; }

  /** Lax, not Strict: the browser has to bring it along when the other site sends it back. */
  private static setAttempt(response: NextResponse, id: string, maxAge: number): void {
    response.cookies.set(COOKIE, id, { httpOnly: true, secure: serverEnv().NODE_ENV === 'production', sameSite: 'lax', path: COOKIE_PATH, maxAge });
  }

  static sendAway(url: string, id: string): NextResponse {
    const response = NextResponse.redirect(url, 303);
    response.headers.set('Cache-Control', 'no-store');
    this.setAttempt(response, id, SSO_ATTEMPT_SECONDS);
    return response;
  }

  static comeBack(result: SsoResult): NextResponse {
    // The panel's own address from the settings: the Host header comes from the caller.
    const target = 'failure' in result ? `/login?sso=${result.failure}` : result.next;
    const response = NextResponse.redirect(new URL(target, serverEnv().PANEL_URL), 303);
    response.headers.set('Cache-Control', 'no-store');
    this.setAttempt(response, '', 0);
    if ('tokens' in result) UserSessionNextService.setCookies(response, result.tokens);
    return response;
  }
}
