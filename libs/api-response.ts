import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { AppError } from '@/libs/app-error';
import { logger } from '@/libs/logger';
import { storable } from '@/libs/storable';
import CommonMessages from '@/modules/common/common.messages';

/** An AppError keeps its status and message; anything else is logged and answered without details. */
export function errorResponse(error: unknown): NextResponse {
  if (error instanceof AppError) {
    return NextResponse.json({ message: error.message }, { status: error.statusCode });
  }
  logger.error('Unhandled error in a route', error);
  return NextResponse.json({ message: CommonMessages.INTERNAL_ERROR }, { status: 500 });
}

const MOST_BYTES = 2_000_000;

/** The body as text, read only as far as it may be long. */
export async function readBody(request: NextRequest, most = MOST_BYTES): Promise<string> {
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let part = await reader?.read(); part && !part.done; part = await reader!.read()) {
    size += part.value.byteLength;
    if (size > most) { await reader!.cancel(); throw new AppError(CommonMessages.TOO_LARGE, 413); }
    parts.push(part.value);
  }
  return Buffer.concat(parts).toString('utf8');
}

/** The parsed body, or undefined when it is not JSON (which then fails validation with a 400). */
export async function readJson(request: NextRequest, most = MOST_BYTES): Promise<unknown> {
  const text = await readBody(request, most);
  try { return storable<unknown>(JSON.parse(text)); } catch { return undefined; }
}
