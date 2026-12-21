// DispatchAir Partner API Client (Server-side ONLY — CitiSignal 5-0)
// Strictly obeys DispatchAir partner rules:
// - Single shared JWT token per server, renewed every 20 hours (retries once on 401)
// - /feeds cached at least 60 minutes (at most 1 call/hour)
// - /status cached at least 65 seconds (at most 1 call/minute)
// - /requestlicense NEVER cached — 1 fresh 60s Icecast URL per listener play

const DA_BASE = 'https://api.dispatchair.app';

export interface DispatchAirLocation {
  city?: string;
  county?: string;
  state?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
}

export interface DispatchAirFeed {
  mount: string;
  descr: string;
  sdescr: string;
  genreId: number;
  online: number;
  listeners: number;
  locations: DispatchAirLocation[];
  alertGuid?: string;
  alertText?: string;
}

interface StatusItem {
  mount: string;
  online?: number;
  listeners?: number;
  alertGuid?: string;
  alertText?: string;
}

let cachedToken: string | null = null;
let tokenRenewAt = 0;
let tokenInFlight: Promise<string> | null = null;

let cachedFeeds: DispatchAirFeed[] = [];
let feedsFetchedAt = 0;
let feedsInFlight: Promise<DispatchAirFeed[]> | null = null;

let statusMap: Map<string, StatusItem> = new Map();
let statusFetchedAt = 0;
let statusInFlight: Promise<Map<string, StatusItem>> | null = null;

const FEEDS_TTL_MS = 61 * 60 * 1000; // 61 min (strictly <= 1/hour)
const STATUS_TTL_MS = 65 * 1000;     // 65 sec (strictly <= 1/minute)

export function isDispatchAirConfigured(): boolean {
  return Boolean(process.env.DA_KEY_ID?.trim() && process.env.DA_KEY_SECRET?.trim());
}

async function fetchNewToken(): Promise<string> {
  const user = (process.env.DA_KEY_ID || '').trim();
  const token = (process.env.DA_KEY_SECRET || '').trim();
  if (!user || !token) {
    throw new Error('DispatchAir credentials not configured on server');
  }
  const resp = await fetch(`${DA_BASE}/createjwt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user, token }),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`DispatchAir createjwt failed (${resp.status}): ${text.slice(0, 120)}`);
  }
  const data = (await resp.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error('DispatchAir createjwt returned no access_token');
  }
  const expiresIn = Number(data.expires_in || 86400);
  cachedToken = data.access_token;
  tokenRenewAt = Date.now() + Math.min(expiresIn * 1000 * 0.8, 20 * 3600 * 1000);
  return cachedToken;
}

export async function getAccessToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedToken && Date.now() < tokenRenewAt) {
    return cachedToken;
  }
  if (!tokenInFlight) {
    tokenInFlight = fetchNewToken().finally(() => {
      tokenInFlight = null;
    });
  }
  return tokenInFlight;
}

async function fetchWithAuth(endpoint: string): Promise<Response> {
  let token = await getAccessToken(false);
  let resp = await fetch(`${DA_BASE}${endpoint}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (resp.status === 401) {
    // Per DispatchAir docs: on 401, get a new token once and retry
    token = await getAccessToken(true);
    resp = await fetch(`${DA_BASE}${endpoint}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  }
  return resp;
}

export async function getDispatchAirFeeds(): Promise<{ feeds: DispatchAirFeed[]; error?: string }> {
  if (!isDispatchAirConfigured()) {
    return { feeds: [], error: 'DispatchAir API credentials not yet added to Render environment.' };
  }

  const now = Date.now();
  if (cachedFeeds.length === 0 || now - feedsFetchedAt > FEEDS_TTL_MS) {
    if (!feedsInFlight) {
      feedsInFlight = (async () => {
        const resp = await fetchWithAuth('/feeds');
        if (!resp.ok) {
          const txt = await resp.text().catch(() => '');
          throw new Error(`DispatchAir /feeds error ${resp.status}: ${txt.slice(0, 160)}`);
        }
        const raw = await resp.json();
        const list: DispatchAirFeed[] = Array.isArray(raw) ? raw : [];
        cachedFeeds = list;
        feedsFetchedAt = Date.now();
        return list;
      })().finally(() => {
        feedsInFlight = null;
      });
    }
    try {
      await feedsInFlight;
    } catch (err) {
      if (cachedFeeds.length === 0) {
        return { feeds: [], error: err instanceof Error ? err.message : String(err) };
      }
    }
  }

  // Merge fresh /status at most once per 65s
  if (Date.now() - statusFetchedAt > STATUS_TTL_MS) {
    if (!statusInFlight) {
      statusInFlight = (async () => {
        const resp = await fetchWithAuth('/status');
        if (resp.ok) {
          const raw = await resp.json();
          const next = new Map<string, StatusItem>();
          if (Array.isArray(raw)) {
            for (const item of raw) {
              if (item && item.mount) next.set(String(item.mount), item);
            }
          }
          statusMap = next;
          statusFetchedAt = Date.now();
        }
        return statusMap;
      })().finally(() => {
        statusInFlight = null;
      });
    }
    try {
      await statusInFlight;
    } catch {
      // Keep last known status
    }
  }

  const merged = cachedFeeds.map((f) => {
    const st = statusMap.get(f.mount);
    if (!st) return f;
    return {
      ...f,
      online: typeof st.online === 'number' ? st.online : f.online,
      listeners: typeof st.listeners === 'number' ? st.listeners : f.listeners,
      alertGuid: st.alertGuid || f.alertGuid,
      alertText: st.alertText || f.alertText,
    };
  });

  return { feeds: merged };
}

export async function requestDispatchAirLicense(mount: string): Promise<{ url?: string; status: number; error?: string }> {
  if (!isDispatchAirConfigured()) {
    return { status: 503, error: 'DispatchAir not configured on server' };
  }
  const cleanMount = mount.trim();
  if (!cleanMount) {
    return { status: 400, error: 'Missing mount parameter' };
  }
  const resp = await fetchWithAuth(`/requestlicense?mount=${encodeURIComponent(cleanMount)}`);
  if (!resp.ok) {
    const txt = await resp.text().catch(() => '');
    return { status: resp.status, error: txt || `License error ${resp.status}` };
  }
  const data = (await resp.json()) as { url?: string };
  if (!data.url) {
    return { status: 502, error: 'DispatchAir returned empty stream URL' };
  }
  return { status: 200, url: data.url };
}
