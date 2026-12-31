import { NextResponse, type NextRequest } from 'next/server';
import { AppError } from '@/libs/app-error';
import { errorResponse } from '@/libs/api-response';
import { logger } from '@/libs/logger';
import { rateLimit } from '@/libs/rate-limit';
import AuthMessages from '@/modules/auth/auth.messages';
import { SsoLogoutDTO } from '@/modules/sso/sso.dto';
import SsoService from '@/modules/sso/sso.service';

/** Called by the server of the other site when a session there has ended. The signature in the token proves who it is. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  const form = await request.formData().catch(() => new FormData());
  const parsed = SsoLogoutDTO.safeParse(Object.fromEntries(form));
  if (!parsed.success) return NextResponse.json({ message: AuthMessages.SSO_LOGOUT_REFUSED }, { status: 400 });

  try {
    await SsoService.signedOut(parsed.data.logout_token);
    return NextResponse.json({ message: AuthMessages.SIGNED_OUT }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof AppError) return errorResponse(error);
    logger.warn('A sign-out message was refused', error);
    return NextResponse.json({ message: AuthMessages.SSO_LOGOUT_REFUSED }, { status: 400 });
  }
}
