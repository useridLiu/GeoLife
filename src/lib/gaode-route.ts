// Gaode (Amap) route planning API client
// Supports: driving, walking, cycling, transit

import type { LatLng } from './geo';

export interface GaodeRoute {
  distance: number; // meters
  duration: number; // seconds
}

export interface GaodeRouteResponse {
  distance: number;
  duration: number;
  origin: string;
  destination: string;
}

const GAODE_BASE = 'https://restapi.amap.com';

/**
 * Get route using Gaode API
 * @param origin - Start point {lng, lat}
 * @param destination - End point {lng, lat}
 * @param mode - Route mode: 'driving', 'walking', 'bicycling'
 * @param apiKey - Gaode API key
 */
export async function getGaodeRoute(
  origin: { lng: number; lat: number },
  destination: { lng: number; lat: number },
  mode: 'driving' | 'walking' | 'bicycling',
  apiKey: string
): Promise<GaodeRoute | null> {
  const originStr = `${origin.lng},${origin.lat}`;
  const destStr = `${destination.lng},${destination.lat}`;
  
  const url = `${GAODE_BASE}/v3/direction/${mode}?origin=${originStr}&destination=${destStr}&key=${apiKey}&extensions=base`;

  try {
    const response = await fetch(url);
    const data = await response.json();

    if (data.status !== '1' || !data.route) return null;

    // Extract route data based on mode
    let distance = 0;
    let duration = 0;

    if (mode === 'driving' && data.route.paths?.[0]) {
      const path = data.route.paths[0];
      distance = parseInt(path.distance) || 0;
      duration = parseInt(path.duration) || 0;
    } else if (mode === 'walking' && data.route.paths?.[0]) {
      const path = data.route.paths[0];
      distance = parseInt(path.distance) || 0;
      duration = parseInt(path.duration) || 0;
    } else if (mode === 'bicycling' && data.route.paths?.[0]) {
      const path = data.route.paths[0];
      distance = parseInt(path.distance) || 0;
      duration = parseInt(path.duration) || 0;
    }

    return { distance, duration };
  } catch (error) {
    console.error(`Gaode ${mode} route request failed:`, error);
    return null;
  }
}

/**
 * Get distance matrix using Gaode distance measurement API
 * Note: This API only supports driving distance, not walking/cycling
 * For walking/cycling, we need to call route API individually
 */
export async function getGaodeDistanceMatrix(
  origins: { lng: number; lat: number }[],
  destinations: { lng: number; lat: number }[],
  apiKey: string
): Promise<{ distances: number[][]; durations: number[][] } | null> {
  if (origins.length === 0 || destinations.length === 0) return null;

  const originsStr = origins.map(o => `${o.lng},${o.lat}`).join('|');
  const destinationsStr = destinations.map(d => `${d.lng},${d.lat}`).join('|');

  const url = `${GAODE_BASE}/v3/distance?origins=${originsStr}&destinations=${destinationsStr}&key=${apiKey}&type=1`;

  try {
    const response = await fetch(url);
    const data = await response.json();

    if (data.status !== '1' || !data.results) return null;

    const n = origins.length;
    const m = destinations.length;
    const distances: number[][] = Array(n).fill(null).map(() => Array(m).fill(0));
    const durations: number[][] = Array(n).fill(null).map(() => Array(m).fill(0));

    // Parse results (flattened array)
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < m; j++) {
        const idx = i * m + j;
        if (data.results[idx]) {
          distances[i][j] = parseInt(data.results[idx].distance) || 0;
          durations[i][j] = parseInt(data.results[idx].duration) || 0;
        }
      }
    }

    return { distances, durations };
  } catch (error) {
    console.error('Gaode distance matrix request failed:', error);
    return null;
  }
}
