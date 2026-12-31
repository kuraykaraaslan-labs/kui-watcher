import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { AppError } from '@/libs/app-error';
import { rateLimit } from '@/libs/rate-limit';
import HostMessages from '@/modules/host/host.messages';
import HostService from '@/modules/host/host.service';
import { MOST_REPORT_BYTES, ReportsDTO } from '@/modules/host/host.types';

/** Read only as far as reports may be long. */
async function readReports(request: NextRequest): Promise<unknown> {
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let part = await reader?.read(); part && !part.done; part = await reader!.read()) {
    size += part.value.byteLength;
    if (size > MOST_REPORT_BYTES) { await reader!.cancel(); throw new AppError(HostMessages.TOO_LARGE, 413); }
    parts.push(part.value);
  }
  // PostgreSQL takes no NUL in a text.
  try { return JSON.parse(Buffer.concat(parts).toString('utf8').replaceAll('\\u0000', '')); } catch { return undefined; }
}

/** An agent says how its server is. The answer tells nothing, because the agent takes no orders. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const { hostId } = await HostService.byRequest(request);
    const body = ReportsDTO.safeParse(await readReports(request));
    if (!body.success) return NextResponse.json({ message: body.error.issues.slice(0, 5) }, { status: 400 });
    await HostService.receive(hostId, body.data, request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim().slice(0, 60) ?? null);
    return NextResponse.json({ received: true });
  } catch (error) {
    return errorResponse(error);
  }
}
