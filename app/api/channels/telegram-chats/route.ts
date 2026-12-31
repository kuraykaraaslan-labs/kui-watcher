import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse, readJson } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import { TelegramChatsDTO } from '@/modules/channel/channel.dto';
import ChannelService from '@/modules/channel/channel.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    await UserSessionNextService.authenticateAdminByRequest(request);
    const body = TelegramChatsDTO.safeParse(await readJson(request));
    if (!body.success) return NextResponse.json({ message: body.error.issues }, { status: 400 });
    return NextResponse.json({ items: await ChannelService.telegramChats(body.data.secret, body.data.channelId) });
  } catch (error) {
    return errorResponse(error);
  }
}
