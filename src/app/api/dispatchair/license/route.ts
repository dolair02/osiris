import { NextRequest, NextResponse } from 'next/server';
import { requestDispatchAirLicense } from '@/lib/dispatchAirClient';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (req.headers.get('x-worker-proxy') !== 'citisignal-api') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const mount = (req.nextUrl.searchParams.get('mount') || '').trim();
  if (!mount) {
    return NextResponse.json({ error: 'Missing mount parameter' }, { status: 400 });
  }

  const result = await requestDispatchAirLicense(mount);
  if (result.status !== 200 || !result.url) {
    return NextResponse.json({ error: result.error || 'License unavailable' }, { status: result.status });
  }

  return NextResponse.json(
    {
      url: result.url,
      mount,
      attribution: 'Audio powered by DispatchAir',
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}
