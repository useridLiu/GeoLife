import { NextRequest, NextResponse } from 'next/server';

// Gaode geocoding API proxy
// User provides their own API key (free at https://lbs.amap.com)

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const query = searchParams.get('q');
  const apiKey = searchParams.get('key');

  if (!query) {
    return NextResponse.json({ error: 'Missing query parameter q' }, { status: 400 });
  }

  if (!apiKey) {
    return NextResponse.json({ error: 'Missing API key. Please configure your Gaode API key in settings.' }, { status: 400 });
  }

  try {
    // Forward geocoding
    const url = new URL('https://restapi.amap.com/v3/place/text');
    url.searchParams.set('key', apiKey);
    url.searchParams.set('keywords', query);
    url.searchParams.set('city', '');
    url.searchParams.set('citylimit', 'false');
    url.searchParams.set('output', 'json');
    url.searchParams.set('offset', '10');
    url.searchParams.set('extensions', 'base');

    const res = await fetch(url.toString(), {
      headers: { 'Accept': 'application/json' },
      next: { revalidate: 3600 },
    });

    if (!res.ok) {
      throw new Error(`Gaode API returned ${res.status}`);
    }

    const data = await res.json();

    if (data.status !== '1' || !data.pois || data.pois.length === 0) {
      // Try geocoding API as fallback
      const geoUrl = new URL('https://restapi.amap.com/v3/geocode/geo');
      geoUrl.searchParams.set('key', apiKey);
      geoUrl.searchParams.set('address', query);
      geoUrl.searchParams.set('output', 'json');

      const geoRes = await fetch(geoUrl.toString(), {
        headers: { 'Accept': 'application/json' },
        next: { revalidate: 3600 },
      });

      const geoData = await geoRes.json();

      if (geoData.status === '1' && geoData.geocodes && geoData.geocodes.length > 0) {
        const results = geoData.geocodes.map((g: Record<string, string>) => {
          const [lng, lat] = (g.location || '0,0').split(',');
          return {
            type: 'Feature' as const,
            geometry: {
              type: 'Point' as const,
              coordinates: [parseFloat(lng), parseFloat(lat)],
            },
            properties: {
              name: g.formatted_address || '',
              street: g.street || '',
              city: g.city || '',
              district: g.district || '',
              type: g.type || 'address',
            },
          };
        });
        return NextResponse.json({ type: 'FeatureCollection', features: results });
      }

      return NextResponse.json({ type: 'FeatureCollection', features: [] });
    }

    // Convert Gaode POI results to GeoJSON format
    const results = data.pois.map((poi: Record<string, string>) => {
      const [lng, lat] = (poi.location || '0,0').split(',');
      return {
        type: 'Feature' as const,
        geometry: {
          type: 'Point' as const,
          coordinates: [parseFloat(lng), parseFloat(lat)],
        },
        properties: {
          name: poi.name || '',
          street: poi.address || '',
          city: poi.cityname || '',
          district: poi.pname || '',
          type: poi.type || 'poi',
        },
      };
    });

    return NextResponse.json({ type: 'FeatureCollection', features: results });
  } catch (error) {
    console.error('Gaode geocoding error:', error);
    return NextResponse.json(
      { error: 'Geocoding failed', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
