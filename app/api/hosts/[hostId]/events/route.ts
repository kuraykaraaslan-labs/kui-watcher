import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import EventService from '@/modules/event/event.service';
import { HostParamsDTO } from '@/modules/host/host.types';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

export async function GET(request: NextRequest, { params }: { params: Promise<Record<string, string>> }): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    await UserSessionNextService.authenticateAdminByRequest(request);
    const target = HostParamsDTO.safeParse(await params);
    if (!target.success) return NextResponse.json({ message: target.error.issues }, { status: 400 });
    return NextResponse.json({ items: await EventService.list(target.data.hostId) });
  } catch (error) {
    return errorResponse(error);
  }
}
