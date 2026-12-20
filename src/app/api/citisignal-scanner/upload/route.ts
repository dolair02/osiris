import { NextRequest, NextResponse } from 'next/server';
import { sanitizeCallId, saveCallAudio, ScannerCallMeta } from '@/lib/citisignalScannerStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const workerTag = req.headers.get('x-worker-proxy');
  if (workerTag !== 'citisignal-api') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const ab = await req.arrayBuffer();
  if (!ab || ab.byteLength < 256 || ab.byteLength > 8 * 1024 * 1024) {
    return NextResponse.json({ error: 'Invalid audio payload size' }, { status: 400 });
  }

  const contentType = req.headers.get('content-type') || 'audio/mp4';
  const rawId = req.headers.get('x-call-id') || `call-${Date.now()}`;
  const callId = sanitizeCallId(rawId) || `call-${Date.now()}`;
  const publicOrigin = (req.headers.get('x-public-origin') || 'https://citisignal-api.dolair02.workers.dev').replace(/\/+$/, '');

  const meta: ScannerCallMeta = {
    id: callId,
    talkgroup: (req.headers.get('x-talkgroup') || '0').trim(),
    alpha: (req.headers.get('x-alpha') || `TG ${req.headers.get('x-talkgroup') || '0'}`).trim(),
    description: (req.headers.get('x-descr') || 'Baltimore County Public Safety').trim(),
    system: (req.headers.get('x-system') || 'Baltimore County P25').trim(),
    freqMhz: Number(req.headers.get('x-freq-mhz') || 0) || 0,
    duration: Number(req.headers.get('x-duration') || 0) || 0,
    timestamp: (req.headers.get('x-timestamp') || new Date().toISOString()).trim(),
    contentType,
    audioURL: `${publicOrigin}/v1/scanner/audio/${callId}.m4a`,
  };

  saveCallAudio(meta, Buffer.from(ab));
  return NextResponse.json({ ok: true, id: callId, audioURL: meta.audioURL }, { status: 201 });
}
