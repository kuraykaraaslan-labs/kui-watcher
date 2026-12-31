import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { hideQueries } from '@/libs/hide';
import { rateLimit } from '@/libs/rate-limit';
import IncidentService from '@/modules/incident/incident.service';
import { ListIncidentsDTO } from '@/modules/incident/incident.types';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { isKey } = await UserSessionNextService.authenticateAdminByRequest(request);
    const query = ListIncidentsDTO.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!query.success) return NextResponse.json({ message: query.error.issues }, { status: 400 });
    const incidents = await IncidentService.list(query.data.page, query.data.limit);
    return NextResponse.json(isKey ? hideQueries(incidents) : incidents);
  } catch (error) {
    return errorResponse(error);
  }
}
