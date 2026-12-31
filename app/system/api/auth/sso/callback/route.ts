import { type NextRequest, type NextResponse } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import { FinishSsoDTO } from '@/modules/sso/sso.dto';
import SsoNextService from '@/modules/sso/sso.next.service';
import SsoService from '@/modules/sso/sso.service';

/** Where the browser comes back to. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'auth');
  if (refused) return refused;

  const parsed = FinishSsoDTO.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return SsoNextService.comeBack({ failure: 'EXPIRED' });

  try {
    return SsoNextService.comeBack(await SsoService.finish(SsoNextService.attemptOf(request), parsed.data));
  } catch (error) {
    return errorResponse(error);
  }
}
