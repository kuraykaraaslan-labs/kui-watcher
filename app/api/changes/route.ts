import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { hideQueries } from '@/libs/hide';
import { rateLimit } from '@/libs/rate-limit';
import { ListChangesDTO } from '@/modules/page/page.dto';
import PageService from '@/modules/page/page.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { isKey } = await UserSessionNextService.authenticateAdminByRequest(request);
    const query = ListChangesDTO.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!query.success) return NextResponse.json({ message: query.error.issues }, { status: 400 });
    const changes = await PageService.list(query.data);
    return NextResponse.json(isKey ? hideQueries(changes) : changes);
  } catch (error) {
    return errorResponse(error);
  }
}
