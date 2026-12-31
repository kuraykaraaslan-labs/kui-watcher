import { NextResponse, type NextRequest } from 'next/server';
import { AppError } from '@/libs/app-error';
import { errorResponse } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';
import UserSessionService from '@/modules/user_session/user_session.service';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'auth');
  if (refused) return refused;

  try {
    const tokens = await UserSessionService.rotate(UserSessionNextService.readTokens(request).refreshToken);
    const response = NextResponse.json({ refreshed: true });
    if (tokens) UserSessionNextService.setCookies(response, tokens);
    return response;
  } catch (error) {
    const response = errorResponse(error);
    // Without this a dead cookie would keep passing the check in proxy.ts.
    if (error instanceof AppError) UserSessionNextService.clearCookies(response);
    return response;
  }
}
