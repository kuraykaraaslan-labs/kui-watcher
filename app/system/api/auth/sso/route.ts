import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import CommonMessages from '@/modules/common/common.messages';
import { StartSsoDTO } from '@/modules/sso/sso.dto';
import SsoNextService from '@/modules/sso/sso.next.service';
import SsoService from '@/modules/sso/sso.service';

/** Sends the browser to the other site. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'auth');
  if (refused) return refused;

  const parsed = StartSsoDTO.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ message: CommonMessages.NOT_FOUND }, { status: 400 });

  try {
    const { id, url } = await SsoService.start(parsed.data.next);
    return SsoNextService.sendAway(url, id);
  } catch (error) {
    return errorResponse(error);
  }
}
