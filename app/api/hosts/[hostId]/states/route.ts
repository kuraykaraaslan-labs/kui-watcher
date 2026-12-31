import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse, readJson } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import HostStateService from '@/modules/host/host.state.service';
import { AgreeDTO, HostParamsDTO } from '@/modules/host/host.types';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

type Context = { params: Promise<Record<string, string>> };

export async function GET(request: NextRequest, { params }: Context): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { session } = await UserSessionNextService.authenticateAdminByRequest(request);
    const target = HostParamsDTO.safeParse(await params);
    if (!target.success) return NextResponse.json({ message: target.error.issues }, { status: 400 });
    return NextResponse.json({ items: await HostStateService.list(target.data.hostId, request.nextUrl.searchParams.get('topic'), session.userId) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest, { params }: Context): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { session } = await UserSessionNextService.authenticateAdminByRequest(request);
    const target = HostParamsDTO.safeParse(await params);
    if (!target.success) return NextResponse.json({ message: target.error.issues }, { status: 400 });
    const body = AgreeDTO.safeParse(await readJson(request));
    if (!body.success) return NextResponse.json({ message: body.error.issues }, { status: 400 });
    await HostStateService.agree(target.data.hostId, body.data, session.userId);
    return NextResponse.json({ agreed: true });
  } catch (error) {
    return errorResponse(error);
  }
}
