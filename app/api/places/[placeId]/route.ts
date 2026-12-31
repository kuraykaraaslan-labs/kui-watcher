import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import PlaceService from '@/modules/place/place.service';
import { PlaceParamsDTO } from '@/modules/place/place.types';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

type Context = { params: Promise<Record<string, string>> };

export async function DELETE(request: NextRequest, { params }: Context): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { session } = await UserSessionNextService.authenticateAdminByRequest(request);
    const target = PlaceParamsDTO.safeParse(await params);
    if (!target.success) return NextResponse.json({ message: target.error.issues }, { status: 400 });
    await PlaceService.remove(target.data.placeId, session.userId);
    return NextResponse.json({ deleted: true });
  } catch (error) {
    return errorResponse(error);
  }
}
