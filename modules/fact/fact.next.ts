import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { errorResponse } from '@/libs/api-response';
import { rateLimit } from '@/libs/rate-limit';
import { BeatDTO } from './fact.dto';
import FactMessages from './fact.messages';
import FactService from './fact.service';

/** A job calls: without a sign-in, because the address itself is the secret. By GET, POST or HEAD, as its tools can. */
export async function beat(request: NextRequest, { params }: { params: Promise<Record<string, string>> }): Promise<NextResponse> {
  const refused = await rateLimit(request, 'api');
  if (refused) return refused;

  try {
    const call = BeatDTO.safeParse(await params);
    if (!call.success) return NextResponse.json({ message: FactMessages.NO_BEAT }, { status: 404 });
    await FactService.beat(call.data.secret, call.data.event);
    return NextResponse.json({ received: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse(error);
  }
}
