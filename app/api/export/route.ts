import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { hideQueries } from '@/libs/hide';
import { rateLimit } from '@/libs/rate-limit';
import TransferService from '@/modules/transfer/transfer.service';
import { ExportDTO } from '@/modules/transfer/transfer.types';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { session, isKey } = await UserSessionNextService.authenticateAdminByRequest(request);
    const query = ExportDTO.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!query.success) return NextResponse.json({ message: query.error.issues }, { status: 400 });
    // The values of headers are given to a person only, never to a key.
    const file = await TransferService.export(query.data.secrets === 'yes' && !isKey, session.userId);
    return new NextResponse(`${JSON.stringify(isKey ? hideQueries(file) : file, null, 2)}\n`, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="watches.json"', 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse(error);
  }
}
