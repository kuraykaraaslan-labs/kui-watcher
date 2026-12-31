import { NextResponse, type NextRequest } from 'next/server';
import CommonMessages from '@/modules/common/common.messages';

const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];

/**
 * Other apps may run under the same domain, and SameSite cookies are sent between hosts of one site.
 * So a change is accepted only from the panel's own pages. A caller that is not a browser sends neither header.
 */
function isForeignChange(request: NextRequest): boolean {
  if (SAFE_METHODS.includes(request.method)) return false;
  const site = request.headers.get('sec-fetch-site');
  return site ? site !== 'same-origin' : request.headers.has('origin');
}

/**
 * Pages: only asks whether a session cookie exists; the API verifies it. Pages hold no data of their own, so a forged
 * cookie shows an empty frame and then the sign-in page.
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith('/api/') || pathname.startsWith('/system/api/')) {
    return isForeignChange(request)
      ? NextResponse.json({ message: CommonMessages.FOREIGN_REQUEST }, { status: 403 })
      : NextResponse.next();
  }
  if (request.cookies.has('accessToken') || request.cookies.has('refreshToken')) return NextResponse.next();
  const login = new URL('/login', request.url);
  if (pathname !== '/') login.searchParams.set('next', `${pathname}${search}`);
  return NextResponse.redirect(login);
}

// Everything except the sign-in page, the icons and Next's own files.
export const config = { matcher: ['/((?!login$|_next/|icon\\.svg$|apple-icon\\.png$).*)'] };
