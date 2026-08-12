'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { DEFAULT_CENTER, DEFAULT_ZOOM } from '@/lib/geo';

interface TripPoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

interface PointSet {
  id: string;
  name: string;
  color: string;
  icon: string;
  points: TripPoint[];
}

interface RouteSegment {
  from: TripPoint;
  to: TripPoint;
  distance: number;
  duration: number;
  geometry: Array<{ lat: number; lng: number }>;
}

interface TripMapViewProps {
  sets: PointSet[];
  routeSegments: RouteSegment[];
  optimizedOrder: Array<{ setId: string; pointIdx: number }>;
  onMapReady?: (map: L.Map) => void;
}

export default function TripMapView({
  sets,
  routeSegments,
  optimizedOrder,
  onMapReady,
}: TripMapViewProps) {
  const mapRef = useRef<L.Map | null>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const markersRef = useRef<L.Marker[]>([]);
  const routeLinesRef = useRef<L.Polyline[]>([]);
  const labelsRef = useRef<L.Marker[]>([]);

  // Initialize map
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const container = mapContainerRef.current;
    container.style.height = '100%';
    container.style.width = '100%';

    const map = L.map(container, {
      center: [DEFAULT_CENTER.lat, DEFAULT_CENTER.lng],
      zoom: DEFAULT_ZOOM,
      zoomControl: false,
    });

    L.tileLayer('https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}', {
      attribution: '&copy; 高德地图',
      maxZoom: 18,
      subdomains: '1234',
    }).addTo(map);

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    setTimeout(() => { map.invalidateSize(); }, 100);

    mapRef.current = map;
    onMapReady?.(map);

    return () => {
      map.remove();
      mapRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update markers
  useEffect(() => {
    if (!mapRef.current) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    labelsRef.current.forEach((l) => l.remove());
    labelsRef.current = [];

    // Build a map from optimized order for numbering
    const orderMap = new Map<string, number>();
    optimizedOrder.forEach((item, idx) => {
      const key = `${item.setId}-${item.pointIdx}`;
      orderMap.set(key, idx + 1);
    });

    let globalIdx = 0;
    sets.forEach((set) => {
      set.points.forEach((point, pIdx) => {
        globalIdx++;
        const orderNum = orderMap.get(`${set.id}-${pIdx}`);

        const icon = L.divIcon({
          className: '',
          html: `<div style="background:${set.color};color:white;width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:15px;box-shadow:0 2px 8px rgba(0,0,0,0.3);border:3px solid white;">${set.icon}</div>`,
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        });

        const popupContent = orderNum
          ? `<b>${set.icon} ${point.name}</b><br/>分类: ${set.name}<br/>路线顺序: 第${orderNum}站`
          : `<b>${set.icon} ${point.name}</b><br/>分类: ${set.name}`;

        const marker = L.marker([point.lat, point.lng], { icon })
          .addTo(mapRef.current!)
          .bindPopup(popupContent);
        markersRef.current.push(marker);

        // Add order number label if optimized
        if (orderNum) {
          const labelIcon = L.divIcon({
            className: '',
            html: `<div style="background:white;color:${set.color};width:20px;height:20px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:bold;box-shadow:0 1px 4px rgba(0,0,0,0.2);border:2px solid ${set.color};">${orderNum}</div>`,
            iconSize: [20, 20],
            iconAnchor: [-10, -10],
          });

          const label = L.marker([point.lat, point.lng], { icon: labelIcon, interactive: false })
            .addTo(mapRef.current!);
          labelsRef.current.push(label);
        }
      });
    });

    // Fit bounds
    const allPoints = sets.flatMap((s) => s.points);
    if (allPoints.length > 1) {
      const bounds = L.latLngBounds(allPoints.map((p) => [p.lat, p.lng] as [number, number]));
      mapRef.current.fitBounds(bounds, { padding: [60, 60] });
    } else if (allPoints.length === 1) {
      mapRef.current.setView([allPoints[0].lat, allPoints[0].lng], 13);
    }
  }, [sets, optimizedOrder]);

  // Draw routes
  useEffect(() => {
    if (!mapRef.current) return;

    routeLinesRef.current.forEach((l) => l.remove());
    routeLinesRef.current = [];

    routeSegments.forEach((seg) => {
      const latlngs = seg.geometry.map((g) => [g.lat, g.lng] as [number, number]);
      const line = L.polyline(latlngs, {
        color: '#0F766E',
        weight: 4,
        opacity: 0.75,
        dashArray: '10, 8',
        lineJoin: 'round',
      }).addTo(mapRef.current!);
      routeLinesRef.current.push(line);

      // Distance label at midpoint
      if (latlngs.length > 0) {
        const midIdx = Math.floor(latlngs.length / 2);
        const mid = latlngs[midIdx];
        const distStr = seg.distance < 1000
          ? `${Math.round(seg.distance)}m`
          : `${(seg.distance / 1000).toFixed(1)}km`;
        const labelIcon = L.divIcon({
          className: '',
          html: `<div style="background:white;color:#0F766E;padding:2px 8px;border-radius:6px;font-size:11px;font-weight:600;box-shadow:0 1px 6px rgba(0,0,0,0.15);white-space:nowrap;border:1px solid #0F766E30;">${distStr}</div>`,
          iconSize: [60, 22],
          iconAnchor: [30, 11],
        });
        const label = L.marker(mid, { icon: labelIcon, interactive: false }).addTo(mapRef.current!);
        labelsRef.current.push(label);
      }
    });

    // Fit to route bounds
    if (routeSegments.length > 0) {
      const allLatLngs = routeSegments.flatMap((seg) =>
        seg.geometry.map((g) => [g.lat, g.lng] as [number, number])
      );
      if (allLatLngs.length > 0) {
        const bounds = L.latLngBounds(allLatLngs);
        mapRef.current.fitBounds(bounds, { padding: [60, 60] });
      }
    }
  }, [routeSegments]);

  return (
    <div className="relative flex-1 min-h-0">
      <div
        ref={mapContainerRef}
        className="absolute inset-0 bg-[#e8e4df]"
      />
    </div>
  );
}
