import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import { badgeOf } from '@/modules/status_page/status_page.badge';
import StatusPageService from '@/modules/status_page/status_page.service';
import { BadgeParamsDTO } from '@/modules/status_page/status_page.types';

type Context = { params: Promise<Record<string, string>> };

/** For anybody, so only what a published status page shows already. */
export async function GET(request: NextRequest, { params }: Context): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const target = BadgeParamsDTO.safeParse(await params);
    const item = target.success ? (await StatusPageService.open(target.data.slug))?.items.find(({ label }) => label === target.data.label) : undefined;
    if (!item) return NextResponse.json({ message: 'There is no such badge.' }, { status: 404 });
    return new NextResponse(badgeOf(item), { headers: { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=60', 'Content-Security-Policy': "default-src 'none'", 'X-Content-Type-Options': 'nosniff' } });
  } catch (error) {
    return errorResponse(error);
  }
}
