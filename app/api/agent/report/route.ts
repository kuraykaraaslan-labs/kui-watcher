import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse, readJson } from '@/libs/api-response';
import { rateLimit, refuseMany } from '@/libs/rate-limit';
import HostService from '@/modules/host/host.service';
import { MOST_REPORT_BYTES, ReportsDTO } from '@/modules/host/host.types';

/** An agent says how its server is. The answer tells nothing, because the agent takes no orders. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { hostId } = await HostService.byRequest(request);
    const tooMany = refuseMany('report', hostId);
    if (tooMany) return tooMany;
    const body = ReportsDTO.safeParse(await readJson(request, MOST_REPORT_BYTES));
    if (!body.success) return NextResponse.json({ message: body.error.issues.slice(0, 5) }, { status: 400 });
    await HostService.receive(hostId, body.data, request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim().slice(0, 60) ?? null);
    return NextResponse.json({ received: true });
  } catch (error) {
    return errorResponse(error);
  }
}
