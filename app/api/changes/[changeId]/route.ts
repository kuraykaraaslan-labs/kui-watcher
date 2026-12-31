import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse, readJson } from '@/libs/api-response';
import { hideQueries } from '@/libs/hide';
import { rateLimit } from '@/libs/rate-limit';
import { ChangeParamsDTO, MarkChangeDTO } from '@/modules/page/page.dto';
import PageService from '@/modules/page/page.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

type Context = { params: Promise<Record<string, string>> };

export async function GET(request: NextRequest, { params }: Context): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { isKey } = await UserSessionNextService.authenticateAdminByRequest(request);
    const target = ChangeParamsDTO.safeParse(await params);
    if (!target.success) return NextResponse.json({ message: target.error.issues }, { status: 400 });
    const change = await PageService.get(target.data.changeId);
    return NextResponse.json(isKey ? hideQueries(change) : change);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: NextRequest, { params }: Context): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    await UserSessionNextService.authenticateAdminByRequest(request);
    const target = ChangeParamsDTO.safeParse(await params);
    if (!target.success) return NextResponse.json({ message: target.error.issues }, { status: 400 });
    const body = MarkChangeDTO.safeParse(await readJson(request));
    if (!body.success) return NextResponse.json({ message: body.error.issues }, { status: 400 });
    await PageService.mark(target.data.changeId, body.data);
    return NextResponse.json({ updated: true });
  } catch (error) {
    return errorResponse(error);
  }
}
