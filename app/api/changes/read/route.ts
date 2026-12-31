import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse, readJson } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import { ReadChangesDTO } from '@/modules/page/page.dto';
import PageService from '@/modules/page/page.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    await UserSessionNextService.authenticateAdminByRequest(request);
    const body = ReadChangesDTO.safeParse(await readJson(request));
    if (!body.success) return NextResponse.json({ message: body.error.issues }, { status: 400 });
    await PageService.readAll(body.data.siteId);
    return NextResponse.json({ updated: true });
  } catch (error) {
    return errorResponse(error);
  }
}
