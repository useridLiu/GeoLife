// OSRM (Open Source Routing Machine) API client
// Uses the free demo server at router.project-osrm.org

import type { LatLng } from './geo';

const OSRM_BASE = 'https://router.project-osrm.org';

export interface OsrmRoute {
  distance: number; // meters
  duration: number; // seconds
  geometry: LatLng[];
}

export interface OsrmResponse {
  routes: Array<{
    distance: number;
    duration: number;
    geometry: string; // encoded polyline
  }>;
  code: string;
}

/**
 * Decode OSRM encoded polyline geometry
 */
function decodePolyline(encoded: string): LatLng[] {
  const coordinates: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;

    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    const dlat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dlat;

    shift = 0;
    result = 0;

    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    const dlng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dlng;

    coordinates.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }

  return coordinates;
}

/**
 * Get route between two or more points
 * Profile: 'driving', 'walking', 'cycling'
 */
export async function getRoute(
  waypoints: LatLng[],
  profile: 'driving' | 'walking' | 'cycling' = 'driving'
): Promise<OsrmRoute | null> {
  if (waypoints.length < 2) return null;

  const coords = waypoints.map((w) => `${w.lng},${w.lat}`).join(';');
  const url = `${OSRM_BASE}/route/v1/${profile}/${coords}?overview=full&geometries=polyline6`;

  try {
    const response = await fetch(url);
    const data: OsrmResponse = await response.json();

    if (data.code !== 'Ok' || !data.routes.length) return null;

    const route = data.routes[0];
    return {
      distance: route.distance,
      duration: route.duration,
      geometry: decodePolyline(route.geometry),
    };
  } catch {
    console.error('OSRM route request failed');
    return null;
  }
}

/**
 * Get distance matrix between multiple points
 * Returns a 2D array of distances (meters) and durations (seconds)
 */
export async function getDistanceMatrix(
  points: LatLng[],
  profile: 'driving' | 'walking' | 'cycling' = 'driving'
): Promise<{ distances: number[][]; durations: number[][] } | null> {
  if (points.length < 2) return null;

  const coords = points.map((p) => `${p.lng},${p.lat}`).join(';');
  const url = `${OSRM_BASE}/table/v1/${profile}/${coords}`;

  try {
    const response = await fetch(url);
    const data = await response.json();

    if (data.code !== 'Ok') return null;

    return {
      distances: data.distances,
      durations: data.durations,
    };
  } catch {
    console.error('OSRM table request failed');
    return null;
  }
}

/**
 * Get trip optimization (OSRM trip service - solves TSP)
 */
export async function getOptimizedTrip(
  waypoints: LatLng[],
  profile: 'driving' | 'walking' | 'cycling' = 'driving'
): Promise<{ waypoints: number[]; distance: number; duration: number } | null> {
  if (waypoints.length < 2) return null;

  const coords = waypoints.map((w) => `${w.lng},${w.lat}`).join(';');
  const url = `${OSRM_BASE}/trip/v1/${profile}/${coords}?source=first&roundtrip=false`;

  try {
    const response = await fetch(url);
    const data = await response.json();

    if (data.code !== 'Ok') return null;

    return {
      waypoints: data.waypoints.map((w: { waypoint_index: number }) => w.waypoint_index),
      distance: data.trips[0].distance,
      duration: data.trips[0].duration,
    };
  } catch {
    console.error('OSRM trip request failed');
    return null;
  }
}
