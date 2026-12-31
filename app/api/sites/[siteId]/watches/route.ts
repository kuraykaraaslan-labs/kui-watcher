import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse, readJson } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import { SiteParamsDTO } from '@/modules/site/site.dto';
import SiteService from '@/modules/site/site.service';
import { WatchSettingsDTO } from '@/modules/watch/watch.dto';
import WatchService from '@/modules/watch/watch.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

type Context = { params: Promise<Record<string, string>> };

export async function POST(request: NextRequest, { params }: Context): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { session } = await UserSessionNextService.authenticateAdminByRequest(request);
    const target = SiteParamsDTO.safeParse(await params);
    if (!target.success) return NextResponse.json({ message: target.error.issues }, { status: 400 });
    const body = WatchSettingsDTO.safeParse(await readJson(request));
    if (!body.success) return NextResponse.json({ message: body.error.issues }, { status: 400 });
    const { siteId } = await SiteService.get(target.data.siteId);
    return NextResponse.json({ watchId: await WatchService.add(siteId, body.data, session.userId) }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
