import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse, readJson } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import StatusPageService from '@/modules/status_page/status_page.service';
import { StatusPageDTO } from '@/modules/status_page/status_page.types';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    await UserSessionNextService.authenticateAdminByRequest(request);
    return NextResponse.json({ items: await StatusPageService.list() });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { session } = await UserSessionNextService.authenticateAdminByRequest(request);
    const body = StatusPageDTO.safeParse(await readJson(request));
    if (!body.success) return NextResponse.json({ message: body.error.issues }, { status: 400 });
    return NextResponse.json({ statusPageId: await StatusPageService.save(null, body.data, session.userId) }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
