'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { DEFAULT_CENTER, DEFAULT_ZOOM } from '@/lib/geo';
import type { TransitRoute } from '@/app/rental/page';

interface InterestPoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
  hourlyWage: number;
}

type CommuteMethod = 'driving' | 'walking' | 'cycling' | 'transit';

interface TimeInfo {
  duration: number;
  available: boolean;
}

interface CommunityMarker {
  lat: number;
  lng: number;
  name: string;
  score: number;
  rent: number;
  commuteTimes?: number[];
  commuteMethods?: CommuteMethod[];
  transitRoutes?: (TransitRoute | null)[];
  commuteCostYuan?: number;
  allCommuteTimes?: ({ duration: number; available: boolean } | null)[][];
  amenitiesScore?: number;
  amenitiesDetails?: {
    categoryId: string;
    categoryName: string;
    icon: string;
    nearestDistance: number;
    nearestName: string;
  }[];
}

interface SelectedCommunity {
  lat: number;
  lng: number;
}

const MARKER_COLORS = [
  '#0F766E', '#D97706', '#7C3AED', '#E11D48', '#059669',
  '#2563EB', '#DC2626', '#9333EA', '#CA8A04', '#0891B2',
];

interface RentalMapViewProps {
  points: InterestPoint[];
  candidates: CommunityMarker[];
  selectedCandidate: SelectedCommunity | null;
  enabledCommuteMethods?: CommuteMethod[];
  onMapReady?: (map: L.Map) => void;
}

export default function RentalMapView({
  points,
  candidates,
  selectedCandidate,
  enabledCommuteMethods = ['driving', 'walking', 'cycling', 'transit'],
  onMapReady,
}: RentalMapViewProps) {
  const mapRef = useRef<L.Map | null>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const markersRef = useRef<L.Marker[]>([]);
  const candidatesLayerRef = useRef<L.LayerGroup | null>(null);
  const selectedMarkerRef = useRef<L.Marker | null>(null);
  const userInteractedRef = useRef(false);
  const pointsRef = useRef(points);

  // Update points ref when points change
  useEffect(() => {
    pointsRef.current = points;
  }, [points]);

  // Initialize map
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [DEFAULT_CENTER.lat, DEFAULT_CENTER.lng],
      zoom: DEFAULT_ZOOM,
      zoomControl: false,
    });

    L.tileLayer('https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}', {
      attribution: '&copy; 高德地图',
      maxZoom: 18,
      subdomains: '1234',
    }).addTo(map);

    L.control.zoom({ position: 'topright' }).addTo(map);

    // Track user interaction
    const onInteraction = () => { userInteractedRef.current = true; };
    map.on('mousedown', onInteraction);
    map.on('wheel', onInteraction);

    candidatesLayerRef.current = L.layerGroup().addTo(map);

    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 100);
    onMapReady?.(map);

    return () => { map.remove(); mapRef.current = null; };
  }, [onMapReady]);

  // Update interest point markers
  useEffect(() => {
    if (!mapRef.current) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    points.forEach((point, idx) => {
      const color = MARKER_COLORS[idx % MARKER_COLORS.length];
      const icon = L.divIcon({
        className: 'custom-marker',
        html: `<div style="background:${color};width:32px;height:32px;border-radius:50%;border:3px solid white;box-shadow:0 2px 8px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;color:white;font-weight:bold;font-size:14px">${idx + 1}</div>`,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });

      const marker = L.marker([point.lat, point.lng], { icon })
        .bindPopup(`<div class="font-medium">${point.name}</div><div class="text-xs text-gray-500 mt-1">时薪: ¥${point.hourlyWage}/小时</div>`)
        .addTo(mapRef.current!);
      markersRef.current.push(marker);
    });

    // Fit bounds if we have points and user hasn't interacted
    if (points.length > 0 && !userInteractedRef.current) {
      const bounds = L.latLngBounds(points.map((p) => [p.lat, p.lng]));
      mapRef.current.fitBounds(bounds, { padding: [80, 80], maxZoom: 13 });
    }
  }, [points]);

  // Update community markers
  useEffect(() => {
    if (!mapRef.current || !candidatesLayerRef.current) return;

    candidatesLayerRef.current.clearLayers();

    candidates.forEach((c) => {
      // Color based on score: green for high, orange for medium, red for low
      const color = c.score >= 70 ? '#059669' : c.score >= 40 ? '#D97706' : '#DC2626';
      const size = Math.max(12, Math.min(24, c.score / 4));

      const icon = L.divIcon({
        className: 'community-marker',
        html: `<div style="background:${color};width:${size}px;height:${size}px;border-radius:50%;border:2px solid white;box-shadow:0 1px 4px rgba(0,0,0,0.3);opacity:0.8"></div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });

      // Build commute info for popup with all methods
      let commuteInfo = '';
      if (c.commuteTimes && c.commuteTimes.length > 0 && pointsRef.current.length > 0) {
        const methodNames: Record<CommuteMethod, string> = {
          driving: '🚗驾车',
          walking: '🚶步行',
          cycling: '🚴骑行',
          transit: '🚇地铁'
        };
        commuteInfo = '<div class="text-xs mt-1 border-t pt-1">';
        c.commuteTimes.forEach((bestTime, idx) => {
          if (idx < pointsRef.current.length && pointsRef.current[idx]) {
            const point = pointsRef.current[idx];
            const bestMethod = c.commuteMethods?.[idx] || 'driving';
            const allTimes = c.allCommuteTimes?.[idx] || [];
            
            commuteInfo += `<div class="mb-1"><span class="font-medium">${point.name}</span>:`;
            commuteInfo += `<div class="ml-1 text-[10px]">`;
            
            // Show only enabled methods
            enabledCommuteMethods.forEach((method) => {
              const methodIdx = ['driving', 'walking', 'cycling', 'transit'].indexOf(method);
              const timeInfo = allTimes[methodIdx];
              const isBest = method === bestMethod;
              if (timeInfo) {
                const timeMin = Math.round(timeInfo.duration / 60);
                const costYuan = Math.round(timeInfo.duration / 3600 * (point.hourlyWage || 50) * 2 * 22);
                const prefix = timeInfo.available ? '' : '≈';
                const suffix = isBest ? '✓最快' : '';
                commuteInfo += `<span class="${isBest ? 'text-teal-700 font-bold' : (timeInfo.available ? 'text-gray-500' : 'text-gray-400')}">${methodNames[method]}:${prefix}${timeMin}分(¥${costYuan})${suffix}</span> `;
              } else {
                commuteInfo += `<span class="text-gray-300">${methodNames[method]}:无数据</span> `;
              }
            });
            
            commuteInfo += `</div>`;
            
            // Show transit details if transit is enabled and has data
            const transitIdx = enabledCommuteMethods.indexOf('transit');
            if (transitIdx >= 0 && allTimes[3] && allTimes[3].available && c.transitRoutes?.[idx]) {
              const route = c.transitRoutes[idx];
              commuteInfo += `<div class="ml-2 text-[10px] text-gray-600 mt-0.5">`;
              commuteInfo += `<div>🚇 换乘${route.transfers}次 | 共${Math.round(route.totalDuration / 60)}分钟</div>`;
              if (route.segments && route.segments.length > 0) {
                route.segments.forEach((step: { instruction: string; duration: number }, stepIdx: number) => {
                  commuteInfo += `<div>${stepIdx + 1}. ${step.instruction} (${Math.round(step.duration / 60)}分钟)</div>`;
                });
              }
              commuteInfo += `</div>`;
            }
            commuteInfo += `</div>`;
          }
        });
        commuteInfo += '</div>';
      }

      L.marker([c.lat, c.lng], { icon })
        .bindPopup(`
          <div class="font-medium">${c.name}</div>
          <div class="text-xs mt-1">
            <span class="text-rose-600 font-medium">¥${c.rent.toLocaleString()}/月</span>
            <span class="ml-2 text-teal-700">评分: ${c.score}</span>
          </div>
          ${commuteInfo}
          ${c.amenitiesScore !== undefined ? `
            <div class="text-xs mt-2 pt-2 border-t border-gray-200">
              <div class="font-medium text-amber-700">配套设施 ${c.amenitiesScore}分</div>
              ${c.amenitiesDetails && c.amenitiesDetails.length > 0 ? `
                <div class="mt-1 space-y-0.5">
                  ${c.amenitiesDetails.filter(d => d.nearestDistance !== Infinity).map(d => `
                    <div class="flex items-center gap-1">
                      <span>${d.icon}</span>
                      <span class="text-gray-600">${d.categoryName}:</span>
                      <span class="font-medium">${d.nearestName}</span>
                      <span class="text-gray-400">(${Math.round(d.nearestDistance)}m)</span>
                    </div>
                  `).join('')}
                </div>
              ` : ''}
            </div>
          ` : ''}
        `)
        .addTo(candidatesLayerRef.current!);
    });
  }, [candidates]);

  // Update selected community marker
  useEffect(() => {
    if (!mapRef.current) return;

    if (selectedMarkerRef.current) {
      selectedMarkerRef.current.remove();
      selectedMarkerRef.current = null;
    }

    if (selectedCandidate) {
      const icon = L.divIcon({
        className: 'selected-marker',
        html: `<div style="background:#0F766E;width:40px;height:40px;border-radius:50%;border:4px solid white;box-shadow:0 3px 12px rgba(0,0,0,0.4);display:flex;align-items:center;justify-content:center">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="white"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/></svg>
        </div>`,
        iconSize: [40, 40],
        iconAnchor: [20, 40],
      });

      selectedMarkerRef.current = L.marker([selectedCandidate.lat, selectedCandidate.lng], { icon, zIndexOffset: 1000 })
        .addTo(mapRef.current);

      if (!userInteractedRef.current) {
        mapRef.current.setView([selectedCandidate.lat, selectedCandidate.lng], 15);
      }
    }
  }, [selectedCandidate]);

  return (
    <div className="flex-1 relative">
      <div ref={mapContainerRef} className="absolute inset-0 bg-[#e8e4df]" />
    </div>
  );
}
