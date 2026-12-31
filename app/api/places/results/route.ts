import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse, readJson } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import PlaceService from '@/modules/place/place.service';
import { ResultDTO } from '@/modules/place/place.types';

/** A place says what it saw. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const place = await PlaceService.byRequest(request);
    const body = ResultDTO.safeParse(await readJson(request));
    if (!body.success) return NextResponse.json({ message: body.error.issues }, { status: 400 });
    await PlaceService.answer(place, body.data);
    return NextResponse.json({ received: true });
  } catch (error) {
    return errorResponse(error);
  }
}
