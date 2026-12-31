import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import PictureService from '@/modules/picture/picture.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';
import { WatchParamsDTO } from '@/modules/watch/watch.dto';

type Context = { params: Promise<Record<string, string>> };

export async function GET(request: NextRequest, { params }: Context): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    await UserSessionNextService.authenticateAdminByRequest(request);
    const target = WatchParamsDTO.safeParse(await params);
    if (!target.success) return NextResponse.json({ message: target.error.issues }, { status: 400 });
    // The panel asks with the time of the picture, so a new one has another address.
    return new NextResponse(new Uint8Array(await PictureService.bytes(target.data.watchId)), { headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=86400', 'Content-Security-Policy': "default-src 'none'", 'X-Content-Type-Options': 'nosniff' } });
  } catch (error) {
    return errorResponse(error);
  }
}
