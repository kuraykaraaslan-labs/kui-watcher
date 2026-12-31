import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import HistoryService from '@/modules/history/history.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';
import { WatchParamsDTO } from '@/modules/watch/watch.dto';

type Context = { params: Promise<Record<string, string>> };

/** With `?format=csv` the days of the last year as a table. */
export async function GET(request: NextRequest, { params }: Context): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    await UserSessionNextService.authenticateAdminByRequest(request);
    const target = WatchParamsDTO.safeParse(await params);
    if (!target.success) return NextResponse.json({ message: target.error.issues }, { status: 400 });
    const { watchId } = target.data;
    if (request.nextUrl.searchParams.get('format') === 'csv') return new NextResponse(await HistoryService.daysAsCsv(watchId), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="uptime.csv"', 'Cache-Control': 'no-store' } });
    return NextResponse.json(await HistoryService.history(watchId));
  } catch (error) {
    return errorResponse(error);
  }
}
