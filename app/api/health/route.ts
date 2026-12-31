import { NextResponse } from 'next/server';
import HealthService from '@/modules/common/health.service';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  const health = await HealthService.check();
  return NextResponse.json(health, { status: health.status === 'ok' ? 200 : 503 });
}
