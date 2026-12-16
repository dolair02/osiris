/**
 * Plain HTTP fetch wrapper with an honest User-Agent header.
 * Keeps the stealthFetch / stealthHeaders exports and signatures so callers remain compatible
 * without IP spoofing, X-Forwarded-For, X-Real-IP, or randomized browser fingerprints.
 */

export const HONEST_USER_AGENT = 'CitiSignal/1.0 (contact: dolair02@gmail.com)';

export function stealthHeaders(extraHeaders?: Record<string, string>): Record<string, string> {
  const merged: Record<string, string> = {
    'User-Agent': HONEST_USER_AGENT,
    ...extraHeaders,
  };
  for (const key of Object.keys(merged)) {
    const lower = key.toLowerCase();
    if (lower === 'x-forwarded-for' || lower === 'x-real-ip') {
      delete merged[key];
    }
  }
  return merged;
}

export async function stealthFetch(
  url: string | URL | Request,
  init?: RequestInit
): Promise<Response> {
  const extraHeaders = init?.headers
    ? Object.fromEntries(
        init.headers instanceof Headers
          ? init.headers.entries()
          : Array.isArray(init.headers)
            ? init.headers
            : Object.entries(init.headers)
      )
    : undefined;

  const headers = stealthHeaders(extraHeaders);

  const controller = new AbortController();
  if (init?.signal) {
    if (init.signal.aborted) {
      controller.abort(init.signal.reason);
    } else {
      init.signal.addEventListener('abort', () => controller.abort(init.signal?.reason), { once: true });
    }
  }

  const timeoutId = setTimeout(() => controller.abort(new Error('Fetch Hard Timeout')), 30000);

  try {
    const res = await fetch(url, { ...init, headers, signal: controller.signal });
    clearTimeout(timeoutId);
    return res;
  } catch (err) {
    clearTimeout(timeoutId);
    throw err;
  }
}
