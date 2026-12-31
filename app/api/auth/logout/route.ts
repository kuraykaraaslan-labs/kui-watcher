import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import AuthMessages from '@/modules/auth/auth.messages';
import AuthService from '@/modules/auth/auth.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

/** Needs no valid access token: an expired session must still be able to end. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    await AuthService.logout(UserSessionNextService.readTokens(request));
    const response = NextResponse.json({ message: AuthMessages.SIGNED_OUT });
    UserSessionNextService.clearCookies(response);
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
