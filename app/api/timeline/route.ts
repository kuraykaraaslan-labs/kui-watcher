import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import TimelineService from '@/modules/timeline/timeline.service';
import { ListTimelineDTO } from '@/modules/timeline/timeline.types';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    await UserSessionNextService.authenticateAdminByRequest(request);
    const query = ListTimelineDTO.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!query.success) return NextResponse.json({ message: query.error.issues }, { status: 400 });
    return NextResponse.json(await TimelineService.list(query.data));
  } catch (error) {
    return errorResponse(error);
  }
}
