import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse, readJson } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import { LookDTO } from '@/modules/page/page.dto';
import PageService from '@/modules/page/page.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'trial');
  if (refused) return refused;

  try {
    await UserSessionNextService.authenticateAdminByRequest(request);
    const body = LookDTO.safeParse(await readJson(request));
    if (!body.success) return NextResponse.json({ message: body.error.issues }, { status: 400 });
    return NextResponse.json(await PageService.look(body.data));
  } catch (error) {
    return errorResponse(error);
  }
}
