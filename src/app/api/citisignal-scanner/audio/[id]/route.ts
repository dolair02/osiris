import { NextRequest, NextResponse } from 'next/server';
import { readCallAudio } from '@/lib/citisignalScannerStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const found = readCallAudio(id);
  if (!found) {
    return NextResponse.json({ error: 'Audio clip expired or not found' }, { status: 404 });
  }

  const total = found.buffer.byteLength;
  const rangeHeader = req.headers.get('range');

  if (rangeHeader && rangeHeader.startsWith('bytes=')) {
    const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-');
    const start = startStr ? Math.max(0, parseInt(startStr, 10)) : 0;
    const end = endStr ? Math.min(total - 1, parseInt(endStr, 10)) : total - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
      return new NextResponse(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${total}` },
      });
    }
    const slice = found.buffer.subarray(start, end + 1);
    return new NextResponse(new Uint8Array(slice), {
      status: 206,
      headers: {
        'Content-Type': found.contentType,
        'Content-Length': String(slice.byteLength),
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=3600',
      },
    });
  }

  return new NextResponse(new Uint8Array(found.buffer), {
    status: 200,
    headers: {
      'Content-Type': found.contentType,
      'Content-Length': String(total),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
