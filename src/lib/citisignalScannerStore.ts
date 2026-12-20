import fs from 'fs';
import path from 'path';

export interface ScannerCallMeta {
  id: string;
  talkgroup: string;
  alpha: string;
  description: string;
  system: string;
  freqMhz: number;
  duration: number;
  timestamp: string;
  contentType: string;
  audioURL: string;
}

const MAX_CALLS = 35;

export function getScannerDir(): string {
  const preferred = '/data/scanner-audio';
  try {
    fs.mkdirSync(preferred, { recursive: true });
    return preferred;
  } catch {
    const fallback = '/tmp/scanner-audio';
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

function getIndexPath(): string {
  return path.join(getScannerDir(), 'index.json');
}

export function sanitizeCallId(raw: string): string {
  return raw.replace(/\.(m4a|mp3|wav)$/i, '').replace(/[^a-zA-Z0-9._-]/g, '');
}

export function readCallsIndex(): ScannerCallMeta[] {
  try {
    const raw = fs.readFileSync(getIndexPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCallAudio(meta: ScannerCallMeta, audioBytes: Buffer): void {
  const dir = getScannerDir();
  const safeId = sanitizeCallId(meta.id);
  const audioPath = path.join(dir, `${safeId}.bin`);
  fs.writeFileSync(audioPath, audioBytes);

  const existing = readCallsIndex();
  const next = [meta, ...existing.filter((c) => c && c.id !== meta.id)];
  const kept = next.slice(0, MAX_CALLS);
  const dropped = next.slice(MAX_CALLS);

  fs.writeFileSync(getIndexPath(), JSON.stringify(kept));

  // Delete expired audio files so /data stays tiny (< 2 MB)
  for (const old of dropped) {
    try {
      const oldId = sanitizeCallId(old.id);
      fs.unlinkSync(path.join(dir, `${oldId}.bin`));
    } catch {
      // ignore missing files
    }
  }
}

export function readCallAudio(rawId: string): { buffer: Buffer; contentType: string } | null {
  const safeId = sanitizeCallId(rawId);
  if (!safeId) return null;
  const audioPath = path.join(getScannerDir(), `${safeId}.bin`);
  if (!fs.existsSync(audioPath)) return null;
  const buffer = fs.readFileSync(audioPath);
  const meta = readCallsIndex().find((c) => sanitizeCallId(c.id) === safeId);
  return {
    buffer,
    contentType: meta?.contentType || 'audio/mp4',
  };
}
