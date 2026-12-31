import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import HostService from '@/modules/host/host.service';
import { HostParamsDTO, HostValuesDTO } from '@/modules/host/host.types';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

type Context = { params: Promise<Record<string, string>> };

export async function GET(request: NextRequest, { params }: Context): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    await UserSessionNextService.authenticateAdminByRequest(request);
    const target = HostParamsDTO.safeParse(await params);
    if (!target.success) return NextResponse.json({ message: target.error.issues }, { status: 400 });
    const asked = HostValuesDTO.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!asked.success) return NextResponse.json({ message: asked.error.issues }, { status: 400 });
    return NextResponse.json(await HostService.courses(target.data.hostId, asked.data.topic, asked.data.window));
  } catch (error) {
    return errorResponse(error);
  }
}
