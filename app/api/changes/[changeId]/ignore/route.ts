import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse, readJson } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import { ChangeParamsDTO, IgnoreDTO } from '@/modules/page/page.dto';
import PageService from '@/modules/page/page.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

type Context = { params: Promise<Record<string, string>> };

export async function POST(request: NextRequest, { params }: Context): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { session } = await UserSessionNextService.authenticateAdminByRequest(request);
    const target = ChangeParamsDTO.safeParse(await params);
    if (!target.success) return NextResponse.json({ message: target.error.issues }, { status: 400 });
    const body = IgnoreDTO.safeParse(await readJson(request));
    if (!body.success) return NextResponse.json({ message: body.error.issues }, { status: 400 });
    await PageService.ignore(target.data.changeId, body.data.pattern, session.userId);
    return NextResponse.json({ updated: true });
  } catch (error) {
    return errorResponse(error);
  }
}
