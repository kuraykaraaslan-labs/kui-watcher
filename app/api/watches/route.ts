import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { hideQueries } from '@/libs/hide';
import { rateLimit } from '@/libs/rate-limit';
import WatchService from '@/modules/watch/watch.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { isKey } = await UserSessionNextService.authenticateAdminByRequest(request);
    const items = await WatchService.list();
    // What is known of a server is for persons.
    return NextResponse.json({ items: isKey ? hideQueries(items.filter(({ watchKind }) => watchKind !== 'HOST')) : items });
  } catch (error) {
    return errorResponse(error);
  }
}
