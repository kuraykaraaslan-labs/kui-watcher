import { NextResponse, type NextRequest } from 'next/server';
import { AppError } from '@/libs/app-error';
import { errorResponse, readBody } from '@/libs/api-response';
import { logger } from '@/libs/logger';
import { rateLimit } from '@/libs/rate-limit';
import AuthMessages from '@/modules/auth/auth.messages';
import { SsoLogoutDTO } from '@/modules/sso/sso.dto';
import SsoService from '@/modules/sso/sso.service';

/** One token, and nobody has shown who they are yet. */
const MOST_BYTES = 32_000;

/** Called by the server of the other site when a session there has ended. The signature in the token proves who it is. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const parsed = SsoLogoutDTO.safeParse(Object.fromEntries(new URLSearchParams(await readBody(request, MOST_BYTES))));
    if (!parsed.success) return NextResponse.json({ message: AuthMessages.SSO_LOGOUT_REFUSED }, { status: 400 });
    await SsoService.signedOut(parsed.data.logout_token);
    return NextResponse.json({ message: AuthMessages.SIGNED_OUT }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof AppError) return errorResponse(error);
    logger.warn('A sign-out message was refused', error);
    return NextResponse.json({ message: AuthMessages.SSO_LOGOUT_REFUSED }, { status: 400 });
  }
}
