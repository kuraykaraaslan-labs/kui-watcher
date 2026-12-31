import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse, readJson } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import { LookSourceDTO } from '@/modules/source/source.dto';
import SourceService from '@/modules/source/source.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'trial');
  if (refused) return refused;

  try {
    await UserSessionNextService.authenticateAdminByRequest(request);
    const body = LookSourceDTO.safeParse(await readJson(request));
    if (!body.success) return NextResponse.json({ message: body.error.issues }, { status: 400 });
    return NextResponse.json(await SourceService.look(body.data));
  } catch (error) {
    return errorResponse(error);
  }
}
