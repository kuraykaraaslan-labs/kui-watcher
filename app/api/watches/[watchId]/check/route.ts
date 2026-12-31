import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import { WatchParamsDTO } from '@/modules/watch/watch.dto';
import WatchService from '@/modules/watch/watch.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

type Context = { params: Promise<Record<string, string>> };

export async function POST(request: NextRequest, { params }: Context): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    await UserSessionNextService.authenticateAdminByRequest(request);
    const target = WatchParamsDTO.safeParse(await params);
    if (!target.success) return NextResponse.json({ message: target.error.issues }, { status: 400 });
    await WatchService.checkNow(target.data.watchId);
    return NextResponse.json({ requested: true }, { status: 202 });
  } catch (error) {
    return errorResponse(error);
  }
}
