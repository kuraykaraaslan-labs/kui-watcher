import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse, readJson } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import { TryFactDTO } from '@/modules/fact/fact.dto';
import FactService from '@/modules/fact/fact.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'trial');
  if (refused) return refused;

  try {
    await UserSessionNextService.authenticateAdminByRequest(request);
    const body = TryFactDTO.safeParse(await readJson(request));
    if (!body.success) return NextResponse.json({ message: body.error.issues }, { status: 400 });
    return NextResponse.json(await FactService.try(body.data));
  } catch (error) {
    return errorResponse(error);
  }
}
