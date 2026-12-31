import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import { ListAuditLogsDTO } from '@/modules/audit_log/audit_log.dto';
import AuditLogService from '@/modules/audit_log/audit_log.service';
import UserSessionNextService from '@/modules/user_session/user_session.next.service';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  const parsed = ListAuditLogsDTO.safeParse(Object.fromEntries(request.nextUrl.searchParams));

  try {
    // Before the validation answer on purpose: a stranger learns nothing about the parameters.
    await UserSessionNextService.authenticateAdminByRequest(request);
    if (!parsed.success) return NextResponse.json({ message: parsed.error.issues }, { status: 400 });
    return NextResponse.json(await AuditLogService.list(parsed.data));
  } catch (error) {
    return errorResponse(error);
  }
}
