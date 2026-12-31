import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import { ShotDTO } from '@/modules/page/page.dto';
import PageService from '@/modules/page/page.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

export async function GET(request: NextRequest, { params }: { params: Promise<Record<string, string>> }): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    await UserSessionNextService.authenticateAdminByRequest(request);
    const target = ShotDTO.safeParse({ ...await params, side: request.nextUrl.searchParams.get('side') });
    if (!target.success) return NextResponse.json({ message: target.error.issues }, { status: 400 });
    const shot = await PageService.shot(target.data.changeId, target.data.side);
    return new NextResponse(new Uint8Array(shot), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600', 'Content-Security-Policy': "default-src 'none'" } });
  } catch (error) {
    return errorResponse(error);
  }
}
