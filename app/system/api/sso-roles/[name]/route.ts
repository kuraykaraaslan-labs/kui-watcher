import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse, readJson } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import { SetSsoRoleDTO, SsoRoleDTO } from '@/modules/sso/sso.dto';
import SsoRoleService from '@/modules/sso/sso.role.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

type Context = { params: Promise<Record<string, string>> };

export async function PATCH(request: NextRequest, { params }: Context): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { session } = await UserSessionNextService.authenticateAdminByRequest(request);
    const role = SsoRoleDTO.safeParse(await params);
    if (!role.success) return NextResponse.json({ message: role.error.issues }, { status: 400 });
    const body = SetSsoRoleDTO.safeParse(await readJson(request));
    if (!body.success) return NextResponse.json({ message: body.error.issues }, { status: 400 });
    await SsoRoleService[body.data.isAccepted ? 'accept' : 'refuse'](role.data.name, session);
    return NextResponse.json({ updated: true });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: NextRequest, { params }: Context): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { session } = await UserSessionNextService.authenticateAdminByRequest(request);
    const role = SsoRoleDTO.safeParse(await params);
    if (!role.success) return NextResponse.json({ message: role.error.issues }, { status: 400 });
    await SsoRoleService.remove(role.data.name, session);
    return NextResponse.json({ deleted: true });
  } catch (error) {
    return errorResponse(error);
  }
}
