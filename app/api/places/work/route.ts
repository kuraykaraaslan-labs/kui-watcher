import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse, readJson } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import PlaceService from '@/modules/place/place.service';
import { AskDTO } from '@/modules/place/place.types';

export const dynamic = 'force-dynamic';

/** A place asks what to do. The answer waits for up to 20 seconds, so a proxy in front must allow that. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const place = await PlaceService.byRequest(request);
    const body = AskDTO.safeParse(await readJson(request));
    if (!body.success) return NextResponse.json({ message: body.error.issues }, { status: 400 });
    return NextResponse.json(await PlaceService.work(place, body.data, request.signal), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse(error);
  }
}
