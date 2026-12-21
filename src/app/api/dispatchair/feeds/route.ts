import { NextRequest, NextResponse } from 'next/server';
import { getDispatchAirFeeds, isDispatchAirConfigured } from '@/lib/dispatchAirClient';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const GENRE_NAMES: Record<number, string> = {
  1: 'Public Safety',
  2: 'Aviation',
  3: 'Rail',
  4: 'Weather',
  5: 'Marine',
  6: 'Amateur Radio',
  7: 'Other',
  8: 'Special Event',
};

export async function GET(req: NextRequest) {
  if (req.headers.get('x-worker-proxy') !== 'citisignal-api') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const stateFilter = (sp.get('state') || '').trim().toLowerCase();
  const query = (sp.get('q') || '').trim().toLowerCase();
  const genreFilter = Number(sp.get('genreId') || 0);
  const onlineOnly = sp.get('onlineOnly') !== '0';
  const limit = Math.min(200, Math.max(1, Number(sp.get('limit') || 80)));

  const { feeds, error } = await getDispatchAirFeeds();

  const statesSet = new Set<string>();
  for (const f of feeds) {
    if (onlineOnly && f.online !== 1) continue;
    for (const loc of f.locations || []) {
      if (loc.state) statesSet.add(loc.state.trim());
    }
  }

  let filtered = feeds.filter((f) => {
    if (onlineOnly && f.online !== 1) return false;
    if (genreFilter > 0 && f.genreId !== genreFilter) return false;
    if (stateFilter && stateFilter !== 'all') {
      const hasState = (f.locations || []).some(
        (l) => (l.state || '').trim().toLowerCase() === stateFilter
      );
      if (!hasState) return false;
    }
    if (query) {
      const hay = [
        f.descr,
        f.sdescr,
        ...(f.locations || []).flatMap((l) => [l.city || '', l.county || '', l.state || '']),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  // Sort by most listeners first so active public-safety feeds bubble to the top
  filtered.sort((a, b) => (b.listeners || 0) - (a.listeners || 0));

  const items = filtered.slice(0, limit).map((f) => {
    const primaryLoc = (f.locations || [])[0] || {};
    return {
      mount: f.mount,
      name: f.descr || 'Live Feed',
      subDescription: f.sdescr || '',
      genreId: f.genreId,
      genreName: GENRE_NAMES[f.genreId] || 'Public Safety',
      online: f.online === 1,
      listeners: f.listeners || 0,
      city: primaryLoc.city || '',
      county: primaryLoc.county || '',
      state: primaryLoc.state || '',
      country: primaryLoc.country || 'United States',
      latitude: primaryLoc.latitude ?? null,
      longitude: primaryLoc.longitude ?? null,
      alertText: f.alertText || null,
    };
  });

  return NextResponse.json({
    configured: isDispatchAirConfigured(),
    attribution: 'Audio powered by DispatchAir',
    partnerURL: 'https://www.dispatchair.app',
    becomeHostURL: 'https://www.dispatchair.app/become-a-host',
    totalMatching: filtered.length,
    availableStates: Array.from(statesSet).sort(),
    error: error || null,
    feeds: items,
  });
}
