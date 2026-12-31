import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { AppError } from '@/libs/app-error';
import { logger } from '@/libs/logger';
import CommonMessages from '@/modules/common/common.messages';

/** An AppError keeps its status and message; anything else is logged and answered without details. */
export function errorResponse(error: unknown): NextResponse {
  if (error instanceof AppError) {
    return NextResponse.json({ message: error.message }, { status: error.statusCode });
  }
  logger.error('Unhandled error in a route', error);
  return NextResponse.json({ message: CommonMessages.INTERNAL_ERROR }, { status: 500 });
}

/** The parsed body, or undefined when it is not JSON (which then fails validation with a 400). */
export async function readJson(request: NextRequest): Promise<unknown> {
  return request.json().catch(() => undefined);
}
