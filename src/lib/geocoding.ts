// Geocoding service
// Primary: Gaode API (via Next.js API route) - excellent Chinese coverage
// Fallback: Photon (based on OpenStreetMap data) - free, no key needed

import type { LatLng } from './geo';

export interface GeocodingResult {
  name: string;
  displayName: string;
  lat: number;
  lng: number;
  type: string;
}

/**
 * Get the Gaode API key from localStorage
 */
export function getGaodeKey(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('gaode_api_key') || null;
}

/**
 * Forward geocoding: address/place name -> coordinates
 * Uses Gaode API when key is available, falls back to Photon
 */
export async function geocode(query: string): Promise<GeocodingResult[]> {
  if (!query.trim()) return [];

  const key = getGaodeKey();

  // Try Gaode first if key is available
  if (key) {
    const gaodeResults = await geocodeWithGaode(query, key);
    if (gaodeResults.length > 0) return gaodeResults;
  }

  // Fallback to Photon
  return geocodeWithPhoton(query);
}

/**
 * Gaode geocoding via Next.js API route proxy
 */
async function geocodeWithGaode(query: string, key: string): Promise<GeocodingResult[]> {
  try {
    const params = new URLSearchParams({ q: query, key });
    const response = await fetch(`/api/geocode?${params}`);

    if (!response.ok) return [];

    const data = await response.json();
    if (!data.features || !Array.isArray(data.features)) return [];

    return data.features.map((feature: {
      properties: {
        name?: string;
        street?: string;
        city?: string;
        district?: string;
        type?: string;
      };
      geometry: {
        coordinates: [number, number];
      };
    }) => {
      const props = feature.properties;
      const [lng, lat] = feature.geometry.coordinates;

      const parts = [
        props.name,
        props.street,
        props.district,
        props.city,
      ].filter(Boolean);

      return {
        name: props.name || 'Unknown',
        displayName: parts.join(', ') || props.name || 'Unknown',
        lat,
        lng,
        type: props.type || 'poi',
      };
    });
  } catch {
    console.warn('Gaode geocoding failed, falling back to Photon');
    return [];
  }
}

/**
 * Photon geocoding (fallback)
 * Based on OpenStreetMap data, biased towards China
 */
async function geocodeWithPhoton(query: string): Promise<GeocodingResult[]> {
  try {
    const params = new URLSearchParams({
      q: query,
      limit: '10',
      lat: '35.0',
      lon: '105.0',
    });

    const response = await fetch(`https://photon.komoot.io/api?${params}`);
    if (!response.ok) return [];

    const data = await response.json();
    if (!data.features || !Array.isArray(data.features)) return [];

    return data.features.map((feature: {
      properties: {
        name?: string;
        street?: string;
        city?: string;
        district?: string;
        country?: string;
        type?: string;
      };
      geometry: {
        coordinates: [number, number];
      };
    }) => {
      const props = feature.properties;
      const [lng, lat] = feature.geometry.coordinates;

      const parts = [
        props.name,
        props.street,
        props.district,
        props.city,
        props.country,
      ].filter(Boolean);

      return {
        name: props.name || 'Unknown',
        displayName: parts.join(', ') || props.name || 'Unknown',
        lat,
        lng,
        type: props.type || 'place',
      };
    });
  } catch {
    console.error('Photon geocoding request failed');
    return [];
  }
}

/**
 * Get city name from coordinates using Gaode reverse geocoding
 */
export async function getCityFromCoords(lng: number, lat: number): Promise<string | null> {
  const key = getGaodeKey();
  if (!key) return null;

  try {
    const url = `https://restapi.amap.com/v3/geocode/regeo?key=${key}&location=${lng},${lat}&output=json`;
    const res = await fetch(url);
    if (!res.ok) return null;

    const data = await res.json();
    if (data.status !== '1' || !data.regeocode) return null;

    return data.regeocode.addressComponent.city || data.regeocode.addressComponent.province || null;
  } catch {
    console.error('Failed to get city from coords');
    return null;
  }
}

/**
 * 获取城市的所有区县
 */
export async function getCityDistricts(city: string): Promise<string[]> {
  const key = getGaodeKey();
  if (!key) return [];

  try {
    const params = new URLSearchParams({
      keywords: city,
      key,
      subdistrict: '1',
      output: 'json',
    });

    const res = await fetch(`https://restapi.amap.com/v3/config/district?${params}`);
    const data = await res.json();

    if (data.status !== '1' || !data.districts?.length) {
      return [];
    }

    const cityDistrict = data.districts[0];
    const districts: string[] = [];

    if (cityDistrict.districts) {
      for (const d of cityDistrict.districts) {
        if (d.name && d.level === '区县') {
          districts.push(d.name);
        }
      }
    }

    return districts;
  } catch (error) {
    console.error('Failed to get city districts:', error);
    return [];
  }
}

/**
 * POI (Point of Interest) search
 * Uses Gaode POI API to find specific types of places (e.g., residential communities)
 */
export interface POIResult {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  type: string;
  tel?: string;
}

/**
 * Fetch one page of POI results from Gaode API
 */
async function fetchGaodePOIPage(query: Record<string, string>): Promise<POIResult[]> {
  const url = `https://restapi.amap.com/v3/place/text?${new URLSearchParams(query)}`;
  const res = await fetch(url);
  if (!res.ok) return [];

  const data = await res.json();
  if (data.status !== '1' || !data.pois || data.pois.length === 0) return [];

  return (data.pois as Array<{
    id: string;
    name: string;
    address: string;
    location: string;
    type: string;
    tel: string;
  }>).map((poi) => {
    const [lng, lat] = poi.location.split(',').map(Number);
    return {
      id: poi.id,
      name: poi.name,
      address: poi.address || '',
      lat,
      lng,
      type: poi.type || '',
      tel: poi.tel || '',
    };
  });
}

/**
 * Search all pages for a single nearby point
 */
async function searchSinglePoint(
  key: string,
  baseQuery: Record<string, string>,
  location: string,
  radius: number,
  maxPages: number,
): Promise<POIResult[]> {
  const results: POIResult[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const query = { ...baseQuery, location, radius: String(radius), page: String(page) };
    const pois = await fetchGaodePOIPage(query);
    if (pois.length === 0) break;
    results.push(...pois);
    if (pois.length < 25) break; // no more pages
  }
  return results;
}

export async function searchPOI(params: {
  keywords: string;
  city?: string;
  types?: string; // Gaode POI type code, e.g., '120000' for residential
  location?: string; // lng,lat for nearby search
  radius?: number; // search radius in meters
  maxResults?: number; // max results to fetch (default: no limit, fetch all)
}): Promise<POIResult[]> {
  const key = getGaodeKey();
  if (!key) return [];

  const maxResults = params.maxResults || Infinity;
  const radiusM = params.radius || 5000;
  const radiusKm = radiusM / 1000;

  const baseQuery: Record<string, string> = {
    key,
    keywords: params.keywords,
    output: 'json',
    offset: '25',
    extensions: 'all',
  };
  if (params.city) baseQuery.city = params.city;
  if (params.types) baseQuery.types = params.types;

  const allResults: POIResult[] = [];
  const seen = new Set<string>();

  const addResults = (pois: POIResult[]) => {
    for (const poi of pois) {
      if (!seen.has(poi.id)) {
        seen.add(poi.id);
        allResults.push(poi);
      }
    }
  };

  try {
    if (params.location) {
      // For large radius, use grid-based search to get more results
      if (radiusM > 10000) {
        // Grid-based search: divide area into overlapping circles
        const [centerLng, centerLat] = params.location.split(',').map(Number);
        const gridRadius = 5000; // 5km per grid cell
        const step = gridRadius * 1.5; // 50% overlap
        
        // Calculate grid points
        const latStep = step / 111000; // degrees
        const lngStep = step / (111000 * Math.cos(centerLat * Math.PI / 180));
        
        const gridPoints: string[] = [];
        const numSteps = Math.ceil(radiusM / step);
        
        for (let i = -numSteps; i <= numSteps; i++) {
          for (let j = -numSteps; j <= numSteps; j++) {
            const lat = centerLat + i * latStep;
            const lng = centerLng + j * lngStep;
            // Check if point is within the original radius
            const dlat = lat - centerLat;
            const dlng = (lng - centerLng) * Math.cos(centerLat * Math.PI / 180);
            const dist = Math.sqrt(dlat * dlat + dlng * dlng) * 111000;
            if (dist <= radiusM) {
              gridPoints.push(`${lng},${lat}`);
            }
          }
        }
        
        // Search each grid point
        for (const point of gridPoints) {
          if (allResults.length >= maxResults) break;
          const pois = await searchSinglePoint(key, baseQuery, point, gridRadius, 10);
          addResults(pois);
        }
      } else {
        // Small radius: single nearby search
        const pois = await searchSinglePoint(key, baseQuery, params.location, radiusM, 40);
        addResults(pois);
      }
    } else {
      // City-wide search: search by district to get more results
      const districts = params.city ? await getCityDistricts(params.city) : [];
      
      if (districts.length > 0) {
        // Search each district separately
        for (const district of districts) {
          if (allResults.length >= maxResults) break;
          
          for (let page = 1; page <= 40; page++) {
            const query = { ...baseQuery, city: district, page: String(page) };
            const pois = await fetchGaodePOIPage(query);
            if (pois.length === 0) break;
            addResults(pois);
            if (allResults.length >= maxResults) break;
            if (pois.length < 25) break;
          }
        }
      } else {
        // Fallback to city-wide search
        for (let page = 1; page <= 40; page++) {
          const query = { ...baseQuery, page: String(page) };
          const pois = await fetchGaodePOIPage(query);
          if (pois.length === 0) break;
          addResults(pois);
          if (allResults.length >= maxResults) break;
          if (pois.length < 25) break;
        }
      }
    }

    return allResults.slice(0, maxResults);
  } catch {
    console.error('Gaode POI search failed');
    return allResults.slice(0, maxResults);
  }
}

/**
 * Reverse geocoding: coordinates -> address
 * Uses Gaode when key available, falls back to OSRM nearest
 */
export async function reverseGeocode(
  lat: number,
  lng: number
): Promise<string | null> {
  const key = getGaodeKey();

  if (key) {
    try {
      const location = `${lng},${lat}`;
      const url = `https://restapi.amap.com/v3/geocode/regeo?key=${key}&location=${encodeURIComponent(location)}&output=json`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (data.status === '1' && data.regeocode) {
          return data.regeocode.formatted_address || null;
        }
      }
    } catch {
      // Fall through to OSRM
    }
  }

  // Fallback to OSRM nearest
  try {
    const response = await fetch(
      `http://router.project-osrm.org/nearest/v1/driving/${lng},${lat}?number=1`
    );
    if (!response.ok) return null;

    const data = await response.json();
    if (!data.waypoints || data.waypoints.length === 0) return null;

    return data.waypoints[0].name || null;
  } catch {
    return null;
  }
}
