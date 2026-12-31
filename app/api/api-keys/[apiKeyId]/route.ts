import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import ApiKeyService from '@/modules/api_key/api_key.service';
import { ApiKeyParamsDTO } from '@/modules/api_key/api_key.types';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

type Context = { params: Promise<Record<string, string>> };

export async function DELETE(request: NextRequest, { params }: Context): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { session } = await UserSessionNextService.authenticateAdminByRequest(request);
    const target = ApiKeyParamsDTO.safeParse(await params);
    if (!target.success) return NextResponse.json({ message: target.error.issues }, { status: 400 });
    await ApiKeyService.remove(target.data.apiKeyId, session.userId);
    return NextResponse.json({ deleted: true });
  } catch (error) {
    return errorResponse(error);
  }
}
