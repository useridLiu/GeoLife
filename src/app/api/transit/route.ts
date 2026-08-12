import { NextRequest, NextResponse } from 'next/server';

// Gaode transit (public transport) route planning API proxy
// User provides their own API key (free at https://lbs.amap.com)

export interface TransitSegment {
  type: 'walk' | 'bus' | 'subway';
  instruction: string;
  duration: number; // seconds
  distance: number; // meters
  line?: string; // bus/subway line name
  stops?: number; // number of stops
}

export interface TransitRoute {
  duration: number; // total seconds
  distance: number; // total meters
  transfers: number; // number of transfers
  segments: TransitSegment[];
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const origin = searchParams.get('origin'); // lng,lat
  const destination = searchParams.get('destination'); // lng,lat
  const city = searchParams.get('city'); // city name or code
  const apiKey = searchParams.get('key');

  if (!origin || !destination) {
    return NextResponse.json({ error: 'Missing origin or destination' }, { status: 400 });
  }

  if (!apiKey) {
    return NextResponse.json({ error: 'Missing API key' }, { status: 400 });
  }

  try {
    const url = new URL('https://restapi.amap.com/v3/direction/transit/integrated');
    url.searchParams.set('key', apiKey);
    url.searchParams.set('origin', origin);
    url.searchParams.set('destination', destination);
    url.searchParams.set('city', city || '');
    url.searchParams.set('output', 'json');
    url.searchParams.set('strategy', '0'); // 0=最快捷, 1=最经济, 2=最少换乘

    const res = await fetch(url.toString(), {
      headers: { 'Accept': 'application/json' },
    });

    if (!res.ok) {
      throw new Error(`Gaode API returned ${res.status}`);
    }

    const data = await res.json();

    if (data.status !== '1' || !data.route || !data.route.transits || data.route.transits.length === 0) {
      return NextResponse.json({ duration: null, distance: null, error: 'No transit route found' });
    }

    // Get the fastest route
    const fastest = data.route.transits.reduce((min: Record<string, unknown>, t: Record<string, unknown>) => {
      const minDuration = parseInt(String(min.duration) || '999999');
      const tDuration = parseInt(String(t.duration) || '999999');
      return tDuration < minDuration ? t : min;
    });

    const durationSec = parseInt(fastest.duration as string) || 0;
    const distanceM = parseInt(fastest.distance as string) || 0;

    // Parse segments
    const segments: TransitSegment[] = [];
    const steps = (fastest.segments as Record<string, unknown>[]) || [];
    
    for (const step of steps) {
      const instruction = step.instruction as string || '';
      const stepDuration = parseInt(step.duration as string) || 0;
      const stepDistance = parseInt(step.distance as string) || 0;
      
      if (step.bus && (step.bus as Record<string, unknown>).bus_lines) {
        const busLines = (step.bus as Record<string, unknown>).bus_lines as Record<string, unknown>[];
        if (busLines && busLines.length > 0) {
          const line = busLines[0];
          const lineName = line.name as string || '';
          const isSubway = lineName.includes('地铁') || lineName.includes('号线');
          segments.push({
            type: isSubway ? 'subway' : 'bus',
            instruction: instruction.replace(/\(.*?\)/g, '').trim(),
            duration: stepDuration,
            distance: stepDistance,
            line: lineName,
            stops: ((line as Record<string, unknown>).bus_stops as unknown[])?.length || 0,
          });
        }
      } else if (step.walking) {
        segments.push({
          type: 'walk',
          instruction: instruction || '步行',
          duration: stepDuration,
          distance: stepDistance,
        });
      }
    }

    // Count transfers (number of bus/subway segments - 1)
    const vehicleSegments = segments.filter(s => s.type !== 'walk');
    const transfers = Math.max(0, vehicleSegments.length - 1);

    return NextResponse.json({
      duration: durationSec,
      distance: distanceM,
      transfers,
      segments,
    });
  } catch (err) {
    console.error('Gaode transit API error:', err);
    return NextResponse.json({ duration: null, distance: null, error: 'API request failed' });
  }
}
