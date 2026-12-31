import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse, readJson } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import { ssoSettings } from '@/modules/sso/sso.client';
import { SsoRoleDTO } from '@/modules/sso/sso.dto';
import SsoRoleService from '@/modules/sso/sso.role.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    await UserSessionNextService.authenticateAdminByRequest(request);
    const settings = ssoSettings();
    return NextResponse.json({ items: await SsoRoleService.list(), host: settings && new URL(settings.issuer).host });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { session } = await UserSessionNextService.authenticateAdminByRequest(request);
    const body = SsoRoleDTO.safeParse(await readJson(request));
    if (!body.success) return NextResponse.json({ message: body.error.issues }, { status: 400 });
    await SsoRoleService.accept(body.data.name, session);
    return NextResponse.json({ accepted: true }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
