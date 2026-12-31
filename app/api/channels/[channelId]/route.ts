import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse, readJson } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import { ChannelDTO, ChannelParamsDTO } from '@/modules/channel/channel.dto';
import ChannelService from '@/modules/channel/channel.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

type Context = { params: Promise<Record<string, string>> };

export async function PUT(request: NextRequest, { params }: Context): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { session } = await UserSessionNextService.authenticateAdminByRequest(request);
    const target = ChannelParamsDTO.safeParse(await params);
    if (!target.success) return NextResponse.json({ message: target.error.issues }, { status: 400 });
    const body = ChannelDTO.safeParse(await readJson(request));
    if (!body.success) return NextResponse.json({ message: body.error.issues }, { status: 400 });
    await ChannelService.change(target.data.channelId, body.data, session.userId);
    return NextResponse.json({ updated: true });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: NextRequest, { params }: Context): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { session } = await UserSessionNextService.authenticateAdminByRequest(request);
    const target = ChannelParamsDTO.safeParse(await params);
    if (!target.success) return NextResponse.json({ message: target.error.issues }, { status: 400 });
    await ChannelService.remove(target.data.channelId, session.userId);
    return NextResponse.json({ deleted: true });
  } catch (error) {
    return errorResponse(error);
  }
}
