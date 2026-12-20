import { NextRequest, NextResponse } from 'next/server';
import { readCallsIndex } from '@/lib/citisignalScannerStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const limitParam = Number(req.nextUrl.searchParams.get('limit') || 25);
  const limit = Math.min(35, Math.max(1, Number.isFinite(limitParam) ? limitParam : 25));
  const calls = readCallsIndex().slice(0, limit);
  return NextResponse.json({
    count: calls.length,
    system: 'Baltimore County P25',
    calls,
  });
}
