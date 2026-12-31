import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import SearchService from '@/modules/search/search.service';
import { SearchDTO } from '@/modules/search/search.types';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { session } = await UserSessionNextService.authenticateAdminByRequest(request);
    const query = SearchDTO.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!query.success) return NextResponse.json({ message: query.error.issues }, { status: 400 });
    return NextResponse.json({ items: await SearchService.find(query.data.q, session.userId) });
  } catch (error) {
    return errorResponse(error);
  }
}
