'use client';

import { useState, useCallback } from 'react';
import { RentalMap } from '@/components/map/MapView';
import { SearchBox } from '@/components/map/SearchBox';
import type { GeocodingResult } from '@/lib/geocoding';
import { generateId, formatDistance, haversineDistance } from '@/lib/geo';
import { searchPOI, getGaodeKey, getCityFromCoords } from '@/lib/geocoding';
import { getGaodeRoute, getGaodeDistanceMatrix } from '@/lib/gaode-route';
import { searchAllAmenities, AMENITY_CATEGORIES, type Amenity } from '@/lib/amenities';

// Transit route details
interface TransitRouteDetails {
  duration: number; // seconds
  distance: number; // meters
  transfers: number;
  totalDuration: number; // seconds (same as duration for consistency)
  segments: {
    type: 'walk' | 'bus' | 'subway';
    instruction: string;
    duration: number;
    distance: number;
    line?: string;
    stops?: number;
  }[];
}

// Fetch transit (subway/bus) route from Gaode API
async function fetchTransitRoute(origin: { lat: number; lng: number }, destination: { lat: number; lng: number }, city: string): Promise<TransitRouteDetails | null> {
  const key = getGaodeKey();
  if (!key) return null;

  try {
    const res = await fetch(`/api/transit?origin=${origin.lng},${origin.lat}&destination=${destination.lng},${destination.lat}&city=${encodeURIComponent(city)}&key=${key}`);
    if (!res.ok) return null;
    const data = await res.json();
    if (data.duration == null) return null;
    return {
      duration: data.duration,
      totalDuration: data.duration,
      distance: data.distance || 0,
      transfers: data.transfers || 0,
      segments: data.segments || [],
    };
  } catch {
    return null;
  }
}

interface InterestPoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
  hourlyWage: number; // hourly wage for this point (used to calculate commute cost)
}

interface Community {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  // Commute data
  commuteTimes: number[]; // seconds to each interest point (fastest)
  commuteMethods: CommuteMethod[]; // fastest method for each interest point
  transitRoutes: (TransitRoute | null)[]; // transit details for each interest point (null if transit not fastest)
  allCommuteTimes: ({ duration: number; available: boolean } | null)[][]; // [pointIdx][methodIdx] = {duration, available}, null if method not enabled
  // Price data
  estimatedRent: number; // yuan/month (auto-estimated)
  actualRent?: number; // yuan/month (user-adjusted, takes priority)
  // Score
  commuteCostYuan: number; // monthly commute cost in yuan
  totalMonthlyCost: number; // rent + commute cost (unweighted)
  weightedCost: number; // weighted cost for scoring
  score: number; // 0-100, higher is better
  // Amenities data
  amenitiesScore?: number; // 0-100, higher means better amenities access
  amenitiesDetails?: {
    categoryId: string;
    categoryName: string;
    icon: string;
    nearestDistance: number; // meters to nearest facility
    nearestName: string;
  }[];
}

interface RoomFilter {
  rooms: number; // 0 = any, 1 = 一室, 2 = 二室, 3 = 三室, 4+ = 四室+
  minArea: number; // sqm
  maxArea: number; // sqm
}

type CommuteMethod = 'driving' | 'walking' | 'cycling' | 'transit';

export interface TransitSegment {
  instruction: string; // e.g., "步行至 望京站"
  duration: number; // seconds
  distance: number; // meters
}

export interface TransitRoute {
  segments: TransitSegment[];
  totalDuration: number; // seconds
  transfers: number;
}

const COMMUTE_METHOD_LABELS: Record<CommuteMethod, string> = {
  driving: '驾车',
  walking: '步行',
  cycling: '骑行',
  transit: '地铁公交',
};

const MARKER_COLORS = [
  '#0F766E', '#D97706', '#7C3AED', '#E11D48', '#059669',
  '#2563EB', '#DC2626', '#9333EA', '#CA8A04', '#0891B2',
];

// Work days per month
const WORK_DAYS = 22;
// Round trip factor
const ROUND_TRIP = 2;
// Default hourly wage for new interest points
const DEFAULT_POINT_HOURLY_WAGE = 50;

export default function RentalPage() {
  const [points, setPoints] = useState<InterestPoint[]>([]);
  const [maxRent, setMaxRent] = useState(6000);
  const [rentWeight, setRentWeight] = useState(40);
  const [commuteWeight, setCommuteWeight] = useState(40);
  const [amenitiesWeight, setAmenitiesWeight] = useState(20);
  const [communityCount, setCommunityCount] = useState(50); // number of communities to show
  const [enabledCommuteMethods, setEnabledCommuteMethods] = useState<CommuteMethod[]>(['driving', 'walking', 'cycling', 'transit']);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [selectedCommunity, setSelectedCommunity] = useState<Community | null>(null);
  const [areaMin, setAreaMin] = useState(30);
  const [areaMax, setAreaMax] = useState(100);
  const [roomFilter, setRoomFilter] = useState<RoomFilter>({
    rooms: 0,
    minArea: 0,
    maxArea: 200,
  });
  const [analyzeProgress, setAnalyzeProgress] = useState('');

  // Amenities configuration
  const [enabledAmenityCategories, setEnabledAmenityCategories] = useState<string[]>(
    AMENITY_CATEGORIES.map(c => c.id)
  );
  const [amenityWeights, setAmenityWeights] = useState<Record<string, number>>(
    Object.fromEntries(AMENITY_CATEGORIES.map(c => [c.id, 100 / AMENITY_CATEGORIES.length]))
  );

  const addPoint = useCallback((result: GeocodingResult) => {
    const newPoint: InterestPoint = {
      id: generateId(),
      name: result.name,
      lat: result.lat,
      lng: result.lng,
      hourlyWage: 50,
    };
    setPoints((prev) => [...prev, newPoint]);
  }, []);

  const removePoint = useCallback((id: string) => {
    setPoints((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const updatePointHourlyWage = useCallback((id: string, hourlyWage: number) => {
    setPoints((prev) =>
      prev.map((p) => (p.id === id ? { ...p, hourlyWage } : p))
    );
  }, []);

  // Calculate amenities score for a community
  const calculateAmenitiesScore = (
    poi: { lat: number; lng: number },
    amenitiesByCategory: Map<string, Amenity[]>
  ): { score: number; details: Community['amenitiesDetails'] } => {
    const details: NonNullable<Community['amenitiesDetails']> = [];
    let weightedScore = 0;
    let totalWeight = 0;

    // For each enabled amenity category, find the nearest facility
    for (const category of AMENITY_CATEGORIES) {
      // Skip if category is not enabled
      if (!enabledAmenityCategories.includes(category.id)) {
        continue;
      }

      const amenities = amenitiesByCategory.get(category.id) || [];
      if (amenities.length === 0) {
        details.push({
          categoryId: category.id,
          categoryName: category.name,
          icon: category.icon,
          nearestDistance: Infinity,
          nearestName: '无数据',
        });
        // Score 0 for missing data, but still apply weight
        const weight = amenityWeights[category.id] || 0;
        totalWeight += weight;
        continue;
      }

      // Find nearest amenity in this category
      let nearestAmenity = amenities[0];
      let nearestDist = haversineDistance(
        { lat: poi.lat, lng: poi.lng },
        { lat: nearestAmenity.lat, lng: nearestAmenity.lng }
      );

      for (const amenity of amenities.slice(1)) {
        const dist = haversineDistance(
          { lat: poi.lat, lng: poi.lng },
          { lat: amenity.lat, lng: amenity.lng }
        );
        if (dist < nearestDist) {
          nearestDist = dist;
          nearestAmenity = amenity;
        }
      }

      details.push({
        categoryId: category.id,
        categoryName: category.name,
        icon: category.icon,
        nearestDistance: nearestDist,
        nearestName: nearestAmenity.name,
      });

      // Score for this category: closer = higher score
      // 0m = 100, 5000m = 0
      const categoryScore = Math.max(0, 100 - (nearestDist / 5000) * 100);
      const weight = amenityWeights[category.id] || 0;
      weightedScore += categoryScore * weight;
      totalWeight += weight;
    }

    // Calculate weighted average score
    const score = totalWeight > 0 ? Math.round(weightedScore / totalWeight) : 0;

    return { score, details };
  };

  const analyze = useCallback(async () => {
    if (points.length === 0) return;

    const hasGaodeKey = !!getGaodeKey();
    if (!hasGaodeKey) {
      alert('请先在右上角设置中配置高德 API Key，小区搜索需要高德数据支持');
      return;
    }

    setIsAnalyzing(true);
    setCommunities([]);
    setSelectedCommunity(null);

    try {
      // Step 1: Get city from first interest point
      setAnalyzeProgress('正在确定城市范围...');
      const firstPoint = points[0];
      const city = await getCityFromCoords(firstPoint.lng, firstPoint.lat);
      
      if (!city) {
        setAnalyzeProgress('无法确定城市，请检查关注地点');
        setIsAnalyzing(false);
        return;
      }

      // Step 2: Check if all interest points are in the same city
      for (let i = 1; i < points.length; i++) {
        const pointCity = await getCityFromCoords(points[i].lng, points[i].lat);
        if (pointCity && pointCity !== city) {
          alert(`关注地点不在同一个城市！\n"${firstPoint.name}" 在 ${city}\n"${points[i].name}" 在 ${pointCity}\n\n请确保所有关注地点在同一城市内。`);
          setIsAnalyzing(false);
          return;
        }
      }

      // Step 3: Search for residential communities in the city (city-wide search)
      setAnalyzeProgress(`正在搜索 ${city} 市内小区...`);
      const pois = await searchPOI({
        keywords: '住宅小区',
        city: city,
        types: '120000', // Residential community type code
        // No location/radius - city-wide search
      });

      if (pois.length === 0) {
        setAnalyzeProgress(`未找到 ${city} 市内小区，请尝试调整关注地点`);
        setIsAnalyzing(false);
        return;
      }

      // Step 3.5: Search for amenities (hospitals, subway stations, malls, supermarkets)
      setAnalyzeProgress(`正在搜索 ${city} 市内周边设施（医院、地铁、商场、超市）...`);
      const amenitiesByCategory = await searchAllAmenities(city, AMENITY_CATEGORIES, 100);
      
      // Log amenity counts
      const amenitySummary = Array.from(amenitiesByCategory.entries())
        .map(([catId, amenities]) => {
          const cat = AMENITY_CATEGORIES.find(c => c.id === catId);
          return `${cat?.name || catId}: ${amenities.length}`;
        })
        .join(', ');
      console.log('Amenities found:', amenitySummary);

      // Step 4: Calculate centroid for rent estimation
      const centroid = {
        lat: points.reduce((s, p) => s + p.lat, 0) / points.length,
        lng: points.reduce((s, p) => s + p.lng, 0) / points.length,
      };

      // Step 5: Estimate rent for each community based on location
      setAnalyzeProgress(`找到 ${pois.length} 个小区，正在估算租金...`);

      // Simple rent estimation model based on distance from centroid
      const estimateRent = (lat: number, lng: number): number => {
        const dlat = lat - centroid.lat;
        const dlng = (lng - centroid.lng) * Math.cos(centroid.lat * Math.PI / 180);
        const distKm = Math.sqrt(dlat * dlat + dlng * dlng) * 111;

        const baseRent = maxRent * 0.9;
        const estimated = baseRent - distKm * 200;
        const hash = Math.abs(Math.sin(lat * 1000 + lng * 1000)) * 0.3 + 0.85;
        return Math.max(1500, Math.round(estimated * hash / 100) * 100);
      };

      // Step 6: Calculate commute times using multiple travel modes
      setAnalyzeProgress('正在计算各小区的多方式通勤时间...');

      // Build points array: [community1, community2, ..., interest1, interest2, ...]
      const allPoints = [
        ...pois.map(p => ({ lat: p.lat, lng: p.lng })),
        ...points.map(p => ({ lat: p.lat, lng: p.lng })),
      ];

      // Check if we have Gaode key
      const gaodeKey = getGaodeKey();
      if (!gaodeKey) {
        throw new Error('请先配置高德 API Key');
      }

      const transitEnabled = enabledCommuteMethods.includes('transit');

      // Get distance matrices using Gaode API
      // For driving: use distance measurement API (batch)
      // For walking/cycling: need to call route API individually
      let drivingMatrix: { distances: number[][]; durations: number[][] } | null = null;
      const walkingMatrix: { distances: number[][]; durations: number[][] } | null = null;
      const cyclingMatrix: { distances: number[][]; durations: number[][] } | null = null;

      // Get driving distance matrix (batch API)
      if (enabledCommuteMethods.includes('driving')) {
        const origins = pois.map(p => ({ lat: p.lat, lng: p.lng }));
        const destinations = points.map(p => ({ lat: p.lat, lng: p.lng }));
        const result = await getGaodeDistanceMatrix(origins, destinations, gaodeKey);
        if (result) {
          // Convert to full matrix format (allPoints x allPoints)
          const n = allPoints.length;
          const distances = Array(n).fill(null).map(() => Array(n).fill(0));
          const durations = Array(n).fill(null).map(() => Array(n).fill(0));
          
          for (let i = 0; i < origins.length; i++) {
            for (let j = 0; j < destinations.length; j++) {
              distances[i][pois.length + j] = result.distances[i][j];
              durations[i][pois.length + j] = result.durations[i][j];
            }
          }
          drivingMatrix = { distances, durations };
        }
      }

      // For walking and cycling, we'll calculate on-demand in the loop below
      // to avoid too many API calls upfront

      // Calculate commute times for all communities
      const communityWithCommute: Array<{ poi: typeof pois[0]; rent: number; totalCommuteCostYuan: number; commuteTimes: number[]; commuteMethods: CommuteMethod[]; transitRoutes: (TransitRoute | null)[]; allCommuteTimes: ({ duration: number; available: boolean } | null)[][] }> = [];

      // Concurrency control for API calls
      const MAX_CONCURRENT = 5;
      let activeRequests = 0;
      const requestQueue: Array<() => Promise<void>> = [];

      const runNext = () => {
        if (requestQueue.length === 0) return;
        if (activeRequests >= MAX_CONCURRENT) return;
        activeRequests++;
        const task = requestQueue.shift()!;
        task().finally(() => {
          activeRequests--;
          runNext();
        });
      };

      for (let i = 0; i < pois.length; i++) {
        const poi = pois[i];
        const rent = estimateRent(poi.lat, poi.lng);

        // Skip if rent exceeds budget
        if (rent > maxRent) continue;

        // Calculate minimum commute time across all enabled travel modes for each interest point
        let totalCommuteCostYuan = 0;
        const commuteTimes: number[] = [];
        const commuteMethods: CommuteMethod[] = [];
        const transitRoutes: (TransitRoute | null)[] = [];
        const allCommuteTimes: ({ duration: number; available: boolean } | null)[][] = [];

        for (let j = 0; j < points.length; j++) {
          const interestIdx = pois.length + j;

          // Get duration from each enabled travel mode
          const durations: { method: CommuteMethod; duration: number }[] = [];
          
          // Driving: from matrix
          if (enabledCommuteMethods.includes('driving') && drivingMatrix?.durations[i]?.[interestIdx]) {
            durations.push({ method: 'driving', duration: drivingMatrix.durations[i][interestIdx] });
          }

          // Walking: call API on-demand
          if (enabledCommuteMethods.includes('walking')) {
            const walkingRoute = await getGaodeRoute(
              { lat: poi.lat, lng: poi.lng },
              { lat: points[j].lat, lng: points[j].lng },
              'walking',
              gaodeKey
            );
            if (walkingRoute && walkingRoute.duration > 0) {
              durations.push({ method: 'walking', duration: walkingRoute.duration });
            }
          }

          // Cycling: call API on-demand
          if (enabledCommuteMethods.includes('cycling')) {
            const cyclingRoute = await getGaodeRoute(
              { lat: poi.lat, lng: poi.lng },
              { lat: points[j].lat, lng: points[j].lng },
              'bicycling',
              gaodeKey
            );
            if (cyclingRoute && cyclingRoute.duration > 0) {
              durations.push({ method: 'cycling', duration: cyclingRoute.duration });
            }
          }

          // Transit: call API
          if (transitEnabled) {
            const transitResult = await fetchTransitRoute(
              { lat: poi.lat, lng: poi.lng },
              { lat: points[j].lat, lng: points[j].lng },
              city
            );
            if (transitResult && transitResult.duration > 0) {
              durations.push({ method: 'transit', duration: transitResult.duration });
              transitRoutes[j] = transitResult;
            }
          }

          // Collect all method times as array [driving, walking, cycling, transit]
          // Only include enabled methods
          const drivingDuration = enabledCommuteMethods.includes('driving') ? (drivingMatrix?.durations[i]?.[interestIdx] ?? null) : null;
          const walkingDuration = durations.find(d => d.method === 'walking')?.duration ?? null;
          const cyclingDuration = durations.find(d => d.method === 'cycling')?.duration ?? null;
          const transitDuration = enabledCommuteMethods.includes('transit') ? (transitRoutes[j]?.totalDuration ?? null) : null;
          
          // Fallback: use haversine distance with average speeds when API fails
          const dlat = poi.lat - points[j].lat;
          const dlng = (poi.lng - points[j].lng) * Math.cos(poi.lat * Math.PI / 180);
          const distKm = Math.sqrt(dlat * dlat + dlng * dlng) * 111;
          
          const fallbackDriving = (distKm / 30) * 3600; // 30 km/h
          const fallbackWalking = (distKm / 5) * 3600;  // 5 km/h
          const fallbackCycling = (distKm / 15) * 3600; // 15 km/h
          
          const methodTimes: ({ duration: number; available: boolean } | null)[] = [
            drivingDuration !== null ? { duration: drivingDuration, available: true } : (enabledCommuteMethods.includes('driving') ? { duration: fallbackDriving, available: false } : null),
            walkingDuration !== null ? { duration: walkingDuration, available: true } : (enabledCommuteMethods.includes('walking') ? { duration: fallbackWalking, available: false } : null),
            cyclingDuration !== null ? { duration: cyclingDuration, available: true } : (enabledCommuteMethods.includes('cycling') ? { duration: fallbackCycling, available: false } : null),
            transitDuration !== null ? { duration: transitDuration, available: true } : null,
          ];
          allCommuteTimes.push(methodTimes);

          // Find the minimum duration from ALL methods (including fallback)
          let minDuration: number | null = null;
          let fastestMethod: CommuteMethod = 'driving';
          
          // Check all enabled methods and their times (including fallback)
          const allMethodDurations: { method: CommuteMethod; duration: number }[] = [];
          if (enabledCommuteMethods.includes('driving') && methodTimes[0]) {
            allMethodDurations.push({ method: 'driving', duration: methodTimes[0].duration });
          }
          if (enabledCommuteMethods.includes('walking') && methodTimes[1]) {
            allMethodDurations.push({ method: 'walking', duration: methodTimes[1].duration });
          }
          if (enabledCommuteMethods.includes('cycling') && methodTimes[2]) {
            allMethodDurations.push({ method: 'cycling', duration: methodTimes[2].duration });
          }
          if (enabledCommuteMethods.includes('transit') && methodTimes[3]) {
            allMethodDurations.push({ method: 'transit', duration: methodTimes[3].duration });
          }
          
          if (allMethodDurations.length > 0) {
            const minEntry = allMethodDurations.reduce((min, curr) => curr.duration < min.duration ? curr : min, allMethodDurations[0]);
            minDuration = minEntry.duration;
            fastestMethod = minEntry.method;
          }

          if (minDuration !== null) {
            commuteTimes.push(minDuration);
            commuteMethods.push(fastestMethod);
            // Commute cost for this point: time(h) * hourlyWage (yuan)
            const commuteCostForPoint = (minDuration / 3600) * points[j].hourlyWage;
            totalCommuteCostYuan += commuteCostForPoint;
          } else {
            // Fallback: use haversine distance * average speed (30 km/h)
            const dlat = poi.lat - points[j].lat;
            const dlng = (poi.lng - points[j].lng) * Math.cos(poi.lat * Math.PI / 180);
            const distKm = Math.sqrt(dlat * dlat + dlng * dlng) * 111;
            const durationSec = (distKm / 30) * 3600;
            commuteTimes.push(durationSec);
            commuteMethods.push('driving');
            const commuteCostForPoint = (durationSec / 3600) * points[j].hourlyWage;
            totalCommuteCostYuan += commuteCostForPoint;
          }
        }

        // Monthly commute cost = totalCommuteCostYuan * roundTrip * workDays
        const commuteCostYuan = totalCommuteCostYuan * ROUND_TRIP * WORK_DAYS;
        // Weighted cost: rentWeight% for rent, (100-rentWeight)% for commute
        const weightedCost = rent * (rentWeight / 100) + commuteCostYuan * ((100 - rentWeight) / 100);

        communityWithCommute.push({ poi, rent, totalCommuteCostYuan, commuteTimes, commuteMethods, transitRoutes, allCommuteTimes });
      }

      // Step 7: Sort by total commute cost (ascending) and take top N
      communityWithCommute.sort((a, b) => a.totalCommuteCostYuan - b.totalCommuteCostYuan);
      const topCommunitiesData = communityWithCommute.slice(0, communityCount);

      // Step 8: Build community results with amenities score
      setAnalyzeProgress(`正在计算 ${topCommunitiesData.length} 个小区的周边配套设施评分...`);
      const communityResults: Community[] = [];
      
      for (const { poi, rent, totalCommuteCostYuan, commuteTimes, commuteMethods, transitRoutes, allCommuteTimes } of topCommunitiesData) {
        // Calculate monthly commute cost: singleTrip * roundTrip * workDays
        const monthlyCommuteCost = totalCommuteCostYuan * ROUND_TRIP * WORK_DAYS;
        // Weighted cost: rentWeight% for rent, (100-rentWeight)% for commute
        const weightedCost = rent * (rentWeight / 100) + monthlyCommuteCost * ((100 - rentWeight) / 100);

        // Calculate amenities score using TSP
        const amenitiesResult = calculateAmenitiesScore(poi, amenitiesByCategory);

        communityResults.push({
          id: `${poi.id}-${poi.id}`,
          name: poi.name,
          address: poi.address,
          lat: poi.lat,
          lng: poi.lng,
          commuteTimes,
          commuteMethods,
          transitRoutes,
          allCommuteTimes,
          commuteCostYuan: Math.round(monthlyCommuteCost),
          estimatedRent: rent,
          totalMonthlyCost: Math.round(rent + monthlyCommuteCost),
          weightedCost: Math.round(weightedCost),
          score: 0, // Will be calculated after normalization
          amenitiesScore: amenitiesResult.score,
          amenitiesDetails: amenitiesResult.details,
        });
      }

      // Step 9: Normalize scores using three weights (rent + commute + amenities)
      if (communityResults.length > 0) {
        const getRent = (c: Community) => c.actualRent ?? c.estimatedRent;
        
        const maxRent = Math.max(...communityResults.map(c => getRent(c)));
        const minRent = Math.min(...communityResults.map(c => getRent(c)));
        const rentRange = maxRent - minRent || 1;

        const maxCommuteCost = Math.max(...communityResults.map(c => c.commuteCostYuan));
        const minCommuteCost = Math.min(...communityResults.map(c => c.commuteCostYuan));
        const commuteRange = maxCommuteCost - minCommuteCost || 1;

        const maxAmenityScore = Math.max(...communityResults.map(c => c.amenitiesScore || 0));
        const minAmenityScore = Math.min(...communityResults.map(c => c.amenitiesScore || 0));
        const amenityRange = maxAmenityScore - minAmenityScore || 1;

        for (const c of communityResults) {
          const rent = getRent(c);
          // Rent score: lower rent = higher score (0-100)
          const rentScore = (1 - (rent - minRent) / rentRange) * 100;
          // Commute cost score: lower commute cost = higher score (0-100)
          const commuteScore = (1 - (c.commuteCostYuan - minCommuteCost) / commuteRange) * 100;
          // Amenities score: higher is better (0-100)
          const amenityScore = ((c.amenitiesScore || 0) - minAmenityScore) / amenityRange * 100;
          // Final score: weighted sum of three components
          c.score = Math.round(
            rentScore * (rentWeight / 100) +
            commuteScore * (commuteWeight / 100) +
            amenityScore * (amenitiesWeight / 100)
          );
        }

        // Sort by score descending for display
        communityResults.sort((a, b) => b.score - a.score);
      }

      setCommunities(communityResults);
      setAnalyzeProgress('');
    } catch (err) {
      console.error('Analysis failed:', err);
      setAnalyzeProgress('分析失败，请检查网络连接');
    }

    setIsAnalyzing(false);
  }, [points, maxRent, rentWeight, commuteWeight, amenitiesWeight, areaMin, areaMax, communityCount, enabledCommuteMethods, enabledAmenityCategories, amenityWeights]);

  const handleSelectCommunity = useCallback((community: Community) => {
    setSelectedCommunity(community);
  }, []);

  // Update rent and recalculate scores when user adjusts rent
  const handleUpdateRent = useCallback((communityId: string, newRent: number) => {
    setCommunities(prev => {
      const getRent = (c: Community) => c.actualRent ?? c.estimatedRent;
      
      const updated = prev.map(c => {
        if (c.id !== communityId) return c;
        const rent = newRent || c.estimatedRent;
        return {
          ...c,
          actualRent: newRent,
          totalMonthlyCost: Math.round(rent + c.commuteCostYuan),
        };
      });
      
      // Recalculate scores with three weights
      const maxRent = Math.max(...updated.map(c => getRent(c)));
      const minRent = Math.min(...updated.map(c => getRent(c)));
      const rentRange = maxRent - minRent || 1;

      const maxCommuteCost = Math.max(...updated.map(c => c.commuteCostYuan));
      const minCommuteCost = Math.min(...updated.map(c => c.commuteCostYuan));
      const commuteRange = maxCommuteCost - minCommuteCost || 1;

      const maxAmenityScore = Math.max(...updated.map(c => c.amenitiesScore || 0));
      const minAmenityScore = Math.min(...updated.map(c => c.amenitiesScore || 0));
      const amenityRange = maxAmenityScore - minAmenityScore || 1;

      return updated.map(c => {
        const rent = getRent(c);
        const rentScore = (1 - (rent - minRent) / rentRange) * 100;
        const commuteScore = (1 - (c.commuteCostYuan - minCommuteCost) / commuteRange) * 100;
        const amenityScore = ((c.amenitiesScore || 0) - minAmenityScore) / amenityRange * 100;
        return {
          ...c,
          score: Math.round(
            rentScore * (rentWeight / 100) +
            commuteScore * (commuteWeight / 100) +
            amenityScore * (amenitiesWeight / 100)
          ),
        };
      }).sort((a, b) => b.score - a.score);
    });
  }, [rentWeight, commuteWeight, amenitiesWeight]);

  const formatCommuteTime = (seconds: number): string => {
    const mins = Math.round(seconds / 60);
    if (mins < 60) return `${mins}分钟`;
    const hours = Math.floor(mins / 60);
    const remainMins = mins % 60;
    return `${hours}小时${remainMins}分钟`;
  };

  return (
    <div className="h-[calc(100vh-4rem)] flex bg-slate-50/30">
      {/* Side Panel */}
      <div className="w-[480px] flex-shrink-0 bg-white border-r border-border/60 flex flex-col overflow-y-auto shadow-xl">
        {/* Header */}
        <div className="p-6 border-b border-border/60 bg-gradient-to-br from-teal-700/10 to-amber-500/8 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-teal-700 to-teal-600 flex items-center justify-center shadow-md">
              <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
              </svg>
            </div>
            <div>
              <h2 className="text-xl font-bold text-foreground tracking-tight">租房选址助手</h2>
              <p className="text-xs text-muted-foreground mt-0.5">智能分析通勤与租金，找到最优选择</p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-6 flex-1">
          {/* Add location */}
          <div className="space-y-3 p-4 rounded-xl bg-gradient-to-br from-slate-50 to-white border border-slate-200/60 shadow-sm">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-teal-700/15 to-teal-600/10 flex items-center justify-center">
                <svg className="w-4 h-4 text-teal-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              </div>
              <div>
                <label className="text-sm font-medium text-foreground">添加关注地点</label>
                <p className="text-xs text-muted-foreground">公司、学校等常去地点</p>
              </div>
            </div>
            <SearchBox
              placeholder="搜索地点..."
              onSelect={addPoint}
              className="w-full"
            />
          </div>

          {/* Interest points list */}
          {points.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 px-1">
                <div className="w-1.5 h-1.5 rounded-full bg-teal-700"></div>
                <label className="text-xs font-medium text-foreground">
                  关注地点
                </label>
                <span className="text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded-full">{points.length}</span>
              </div>
              {points.map((point, idx) => (
                <div
                  key={point.id}
                  className="flex items-center gap-3 p-3 bg-white rounded-xl border border-slate-200/60 hover:border-teal-700/30 hover:shadow-md transition-all duration-200"
                >
                  <span
                    className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold flex-shrink-0 shadow-sm"
                    style={{ background: MARKER_COLORS[idx % MARKER_COLORS.length] }}
                  >
                    {idx + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate text-foreground">{point.name}</div>
                    <div className="flex items-center gap-2 mt-1.5">
                      <span className="text-xs text-muted-foreground">时薪</span>
                      <input
                        type="number"
                        value={point.hourlyWage}
                        onChange={(e) => updatePointHourlyWage(point.id, Number(e.target.value) || 0)}
                        className="w-16 h-7 text-xs px-2 border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                        min="0"
                        step="10"
                      />
                      <span className="text-xs text-muted-foreground">元/时</span>
                    </div>
                  </div>
                  <button
                    onClick={() => removePoint(point.id)}
                    className="p-1.5 hover:bg-red-50 rounded-lg transition-colors group"
                  >
                    <svg className="w-4 h-4 text-muted-foreground group-hover:text-red-500 transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Filters */}
          <div className="space-y-4 bg-gradient-to-br from-amber-50/50 to-transparent rounded-xl p-4 border border-amber-100/50">
            <div className="flex items-center gap-2 px-1">
              <div className="w-1.5 h-1.5 rounded-full bg-amber-600"></div>
              <label className="text-xs font-medium text-foreground">
                筛选条件
              </label>
            </div>

            {/* Area range filter */}
            <div>
              <label className="text-xs text-muted-foreground mb-2 block">房源面积 (m²)</label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={areaMin}
                  onChange={(e) => setAreaMin(Number(e.target.value))}
                  min={0}
                  max={300}
                  className="w-20 px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white
                             focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
                <span className="text-sm text-muted-foreground">-</span>
                <input
                  type="number"
                  value={areaMax}
                  onChange={(e) => setAreaMax(Number(e.target.value))}
                  min={0}
                  max={500}
                  className="w-20 px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white
                             focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
                <span className="text-xs text-muted-foreground">m²</span>
              </div>
            </div>

            {/* Room filter */}
            <div>
              <label className="text-xs text-muted-foreground mb-2 block">户型偏好</label>
              <div className="flex gap-2 flex-wrap">
                {[
                  { value: 0, label: '不限' },
                  { value: 1, label: '一室' },
                  { value: 2, label: '二室' },
                  { value: 3, label: '三室' },
                  { value: 4, label: '四室+' },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => setRoomFilter(prev => ({ ...prev, rooms: opt.value }))}
                    className={`px-3.5 py-1.5 text-xs rounded-lg border transition-all ${
                      roomFilter.rooms === opt.value
                        ? 'bg-teal-700 text-white border-teal-700 shadow-sm'
                        : 'bg-white border-slate-200 hover:border-teal-700/50 hover:bg-teal-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Max rent */}
            <div>
              <div className="flex justify-between items-center mb-2">
                <label className="text-xs text-muted-foreground">月租预算上限</label>
                <span className="text-sm font-semibold text-teal-700 bg-teal-50 px-2 py-0.5 rounded">¥{maxRent.toLocaleString()}</span>
              </div>
              <input
                type="range"
                min={1500}
                max={20000}
                step={500}
                value={maxRent}
                onChange={(e) => setMaxRent(Number(e.target.value))}
                className="w-full accent-teal-700"
              />
              <div className="flex justify-between text-xs text-muted-foreground mt-1">
                <span>¥1,500</span>
                <span>¥20,000</span>
              </div>
            </div>

            {/* Commute methods */}
            <div>
              <div className="flex items-center gap-2 px-1 mb-3">
                <div className="w-1.5 h-1.5 rounded-full bg-blue-500"></div>
                <span className="text-xs font-medium text-foreground">通勤方式</span>
                <span className="text-xs text-muted-foreground">（可多选）</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {[
                  { key: 'driving', label: '驾车', icon: '🚗' },
                  { key: 'walking', label: '步行', icon: '🚶' },
                  { key: 'cycling', label: '骑行', icon: '🚴' },
                  { key: 'transit', label: '地铁公交', icon: '🚇' },
                ].map(({ key, label, icon }) => (
                  <label
                    key={key}
                    className={`flex items-center gap-1.5 px-4 py-2.5 rounded-xl border cursor-pointer transition-all duration-200 shadow-sm ${
                      enabledCommuteMethods.includes(key as CommuteMethod)
                        ? 'bg-gradient-to-br from-teal-50 to-teal-100/50 border-teal-400 text-teal-700 shadow-md scale-105'
                        : 'bg-white border-slate-200 text-muted-foreground hover:border-teal-300 hover:bg-teal-50/30 hover:shadow-sm'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={enabledCommuteMethods.includes(key as CommuteMethod)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setEnabledCommuteMethods([...enabledCommuteMethods, key as CommuteMethod]);
                        } else if (enabledCommuteMethods.length > 1) {
                          setEnabledCommuteMethods(enabledCommuteMethods.filter(m => m !== key));
                        }
                      }}
                      className="sr-only"
                    />
                    <span>{icon}</span>
                    <span className="text-sm">{label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Amenities categories */}
            <div>
              <div className="flex items-center gap-2 px-1 mb-3">
                <div className="w-1.5 h-1.5 rounded-full bg-amber-500"></div>
                <span className="text-xs font-medium text-foreground">配套设施</span>
                <span className="text-xs text-muted-foreground">（可多选）</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {AMENITY_CATEGORIES.map((category) => (
                  <label
                    key={category.id}
                    className={`flex items-center gap-1.5 px-4 py-2.5 rounded-xl border cursor-pointer transition-all duration-200 shadow-sm ${
                      enabledAmenityCategories.includes(category.id)
                        ? 'bg-amber-50 border-amber-300 text-amber-700 shadow-sm'
                        : 'bg-white border-slate-200 text-muted-foreground hover:border-amber-200 hover:bg-amber-50/50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={enabledAmenityCategories.includes(category.id)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setEnabledAmenityCategories([...enabledAmenityCategories, category.id]);
                        } else {
                          setEnabledAmenityCategories(enabledAmenityCategories.filter(id => id !== category.id));
                        }
                      }}
                      className="sr-only"
                    />
                    <span>{category.icon}</span>
                    <span className="text-sm">{category.name}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Amenities weights */}
            <div>
              <div className="text-sm mb-2">
                <span className="text-muted-foreground">配套设施权重（总和 ≤ 100%，未分配部分不参与评分）</span>
              </div>
              <div className="space-y-3">
                {AMENITY_CATEGORIES.filter(c => enabledAmenityCategories.includes(c.id)).map((category) => (
                  <div key={category.id}>
                    <div className="flex justify-between text-sm mb-1">
                      <span className="text-muted-foreground">{category.icon} {category.name}</span>
                      <span className="font-medium text-amber-600">{Math.round(amenityWeights[category.id] || 0)}%</span>
                    </div>
                    <div className="relative">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={amenityWeights[category.id] || 0}
                        onChange={(e) => {
                          const newWeight = Number(e.target.value);
                          const currentSum = AMENITY_CATEGORIES
                            .filter(c => enabledAmenityCategories.includes(c.id))
                            .reduce((sum, c) => sum + (amenityWeights[c.id] || 0), 0);
                          const oldWeight = amenityWeights[category.id] || 0;
                          const maxAllowed = 100 - (currentSum - oldWeight);
                          if (newWeight <= maxAllowed) {
                            setAmenityWeights({
                              ...amenityWeights,
                              [category.id]: newWeight,
                            });
                          }
                        }}
                        className="w-full accent-amber-600"
                      />
                      {AMENITY_CATEGORIES.filter(c => enabledAmenityCategories.includes(c.id)).reduce((sum, c) => sum + (amenityWeights[c.id] || 0), 0) >= 100 && (
                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs">🔒</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Amenities weights summary */}
              <div className="text-xs text-muted-foreground mt-2 pt-2 border-t border-border/50">
                当前总和：{AMENITY_CATEGORIES.filter(c => enabledAmenityCategories.includes(c.id)).reduce((sum, c) => sum + (amenityWeights[c.id] || 0), 0)}%
                {AMENITY_CATEGORIES.filter(c => enabledAmenityCategories.includes(c.id)).reduce((sum, c) => sum + (amenityWeights[c.id] || 0), 0) >= 100 && ' ✓'}
                {AMENITY_CATEGORIES.filter(c => enabledAmenityCategories.includes(c.id)).reduce((sum, c) => sum + (amenityWeights[c.id] || 0), 0) < 100 && '（未分配部分不参与评分）'}
              </div>
            </div>

            {/* Community count */}
            <div>
              <div className="flex justify-between text-sm mb-1.5">
                <span className="text-muted-foreground">推荐小区数量</span>
                <span className="font-medium text-teal-700">{communityCount} 个</span>
              </div>
              <input
                type="range"
                min={10}
                max={500}
                step={10}
                value={communityCount}
                onChange={(e) => setCommunityCount(Number(e.target.value))}
                className="w-full accent-teal-700"
              />
              <div className="flex justify-between text-xs text-muted-foreground mt-0.5">
                <span>10 个</span>
                <span>500 个</span>
              </div>
            </div>

            {/* Three weights: rent, commute, amenities */}
            <div>
              <div className="text-sm mb-3">
                <span className="text-muted-foreground">权重分配（总和 ≤ 100%，未分配部分不参与评分）</span>
              </div>
              
              {/* Rent weight */}
              <div className="mb-3">
                <div className="flex justify-between text-sm mb-1">
                  <span className="text-muted-foreground">租金</span>
                  <span className="font-medium text-emerald-600">{rentWeight}%</span>
                </div>
                <div className="relative">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={rentWeight}
                    onChange={(e) => {
                      const newRent = Number(e.target.value);
                      const maxAllowed = 100 - commuteWeight - amenitiesWeight;
                      if (newRent <= maxAllowed) {
                        setRentWeight(newRent);
                      }
                    }}
                    className="w-full accent-emerald-600"
                  />
                  {rentWeight + commuteWeight + amenitiesWeight >= 100 && (
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs">🔒</span>
                  )}
                </div>
              </div>

              {/* Commute weight */}
              <div className="mb-3">
                <div className="flex justify-between text-sm mb-1">
                  <span className="text-muted-foreground">通勤</span>
                  <span className="font-medium text-blue-600">{commuteWeight}%</span>
                </div>
                <div className="relative">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={commuteWeight}
                    onChange={(e) => {
                      const newCommute = Number(e.target.value);
                      const maxAllowed = 100 - rentWeight - amenitiesWeight;
                      if (newCommute <= maxAllowed) {
                        setCommuteWeight(newCommute);
                      }
                    }}
                    className="w-full accent-blue-600"
                  />
                  {rentWeight + commuteWeight + amenitiesWeight >= 100 && (
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs">🔒</span>
                  )}
                </div>
              </div>

              {/* Amenities weight */}
              <div>
                <div className="flex justify-between text-sm mb-1">
                  <span className="text-muted-foreground">配套设施</span>
                  <span className="font-medium text-amber-600">{amenitiesWeight}%</span>
                </div>
                <div className="relative">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={amenitiesWeight}
                    onChange={(e) => {
                      const newAmenities = Number(e.target.value);
                      const maxAllowed = 100 - rentWeight - commuteWeight;
                      if (newAmenities <= maxAllowed) {
                        setAmenitiesWeight(newAmenities);
                      }
                    }}
                    className="w-full accent-amber-600"
                  />
                  {rentWeight + commuteWeight + amenitiesWeight >= 100 && (
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs">🔒</span>
                  )}
                </div>
              </div>

              {/* Summary */}
              <div className="mt-3 pt-3 border-t border-border/50 text-xs text-muted-foreground">
                <p>当前总和：{rentWeight + commuteWeight + amenitiesWeight}% {rentWeight + commuteWeight + amenitiesWeight === 100 ? '✓' : '（未分配部分不参与评分）'}</p>
              </div>
            </div>
          </div>

          {/* Analyze button */}
          <button
            onClick={analyze}
            disabled={points.length === 0 || isAnalyzing}
            className="w-full py-5 px-6 bg-gradient-to-r from-teal-600 via-teal-700 to-teal-600 text-white rounded-2xl font-bold text-lg
                       hover:from-teal-500 hover:via-teal-600 hover:to-teal-500 active:scale-[0.97] transition-all duration-200
                       disabled:opacity-40 disabled:cursor-not-allowed disabled:active:scale-100
                       shadow-2xl shadow-teal-600/40 hover:shadow-teal-500/50
                       border-2 border-white/20 hover:border-white/30
                       ring-2 ring-teal-600/20 hover:ring-teal-500/30"
          >
            {isAnalyzing ? (
              <span className="flex items-center justify-center gap-3">
                <div className="h-5 w-5 border-3 border-white/30 border-t-white rounded-full animate-spin" />
                <span>{analyzeProgress || '分析中...'}</span>
              </span>
            ) : (
              <span className="flex items-center justify-center gap-3">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                <span>开始分析</span>
              </span>
            )}
          </button>

          {/* Cost formula explanation */}
          <div className="text-sm bg-gradient-to-br from-teal-50 to-blue-50 rounded-xl p-5 space-y-2 border-2 border-teal-200 shadow-sm">
            <p className="font-bold text-teal-900 text-base flex items-center gap-2">
              <span className="text-xl">📊</span> 综合评分公式
            </p>
            <div className="bg-white/80 rounded-lg p-3 space-y-1.5 font-mono text-sm text-gray-700 border border-teal-100">
              <p className="font-semibold">通勤成本 = 时间(h) × 时薪 × 2(往返) × 22(工作日)</p>
              <p className="font-semibold">评分 = 租金×{rentWeight}% + 通勤×{commuteWeight}% + 配套×{amenitiesWeight}%</p>
            </div>
            <div className="space-y-1.5 pt-2">
              <p className="flex items-center gap-2 text-sm">
                <span className="inline-block w-3 h-3 rounded-full bg-emerald-500 shadow-sm" />
                <span className="text-emerald-700 font-semibold">租金 {rentWeight}%</span>
                <span className="text-gray-600">— 越看重月租便宜</span>
              </p>
              <p className="flex items-center gap-2 text-sm">
                <span className="inline-block w-3 h-3 rounded-full bg-blue-500 shadow-sm" />
                <span className="text-blue-700 font-semibold">通勤 {commuteWeight}%</span>
                <span className="text-gray-600">— 越看重时间短</span>
              </p>
              <p className="flex items-center gap-2 text-sm">
                <span className="inline-block w-3 h-3 rounded-full bg-amber-500 shadow-sm" />
                <span className="text-amber-700 font-semibold">配套 {amenitiesWeight}%</span>
                <span className="text-gray-600">— 越看重设施近</span>
              </p>
            </div>
            {rentWeight + commuteWeight + amenitiesWeight < 100 && (
              <p className="pt-1.5 border-t border-border/50 text-muted-foreground/80 text-[11px]">
                💡 未分配的 {100 - rentWeight - commuteWeight - amenitiesWeight}% 不参与评分
              </p>
            )}
          </div>
        </div>

        {/* Results */}
        {communities.length > 0 && (
          <div className="border-t border-border/50">
            <div className="sticky top-0 bg-gradient-to-b from-background to-background/95 backdrop-blur-md px-5 py-3.5 border-b border-border/50 flex items-center justify-between z-10 shadow-sm">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <span className="text-base"></span> 推荐小区
                <span className="text-xs font-normal text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
                  {communities.length}
                </span>
              </h3>
            </div>
            <div className="divide-y divide-border/30 max-h-[calc(100vh-200px)] overflow-y-auto">
              {communities.map((c, idx) => (
                <button
                  key={c.id}
                  onClick={() => handleSelectCommunity(c)}
                  className={`w-full text-left px-5 py-4 transition-all duration-200
                    ${selectedCommunity?.id === c.id
                      ? 'bg-gradient-to-r from-teal-700/10 to-transparent border-l-[3px] border-l-teal-700 shadow-sm'
                      : 'hover:bg-muted/30 hover:shadow-sm border-l-[3px] border-l-transparent'
                    }`}
                >
                  {/* Header: name + score */}
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-semibold text-foreground truncate flex-1">
                      {idx === 0 && <span className="mr-1">🥇</span>}
                      {idx === 1 && <span className="mr-1">🥈</span>}
                      {idx === 2 && <span className="mr-1"></span>}
                      {c.name}
                    </span>
                    <span className={`text-xs font-bold px-2.5 py-1 rounded-full ml-2 ${
                      c.score >= 80 ? 'bg-gradient-to-br from-emerald-100 to-emerald-50 text-emerald-700 shadow-sm' :
                      c.score >= 60 ? 'bg-gradient-to-br from-amber-100 to-amber-50 text-amber-700 shadow-sm' :
                      'bg-gradient-to-br from-slate-100 to-slate-50 text-slate-600 shadow-sm'
                    }`}>
                      {c.score}分
                    </span>
                  </div>
                  {/* Address */}
                  <div className="text-xs text-muted-foreground mb-2 truncate">
                    {c.address}
                  </div>
                  {/* Cost row */}
                  <div className="flex items-center gap-2 text-xs flex-wrap">
                    <div className="flex items-center gap-1 bg-rose-50 px-2 py-1 rounded-md">
                      <span className="text-rose-600 font-bold text-sm">¥</span>
                      <input
                        type="number"
                        value={c.actualRent ?? c.estimatedRent}
                        onChange={(e) => handleUpdateRent(c.id, parseInt(e.target.value) || 0)}
                        className="w-14 px-1 py-0.5 text-xs border-0 bg-transparent text-rose-600 font-bold focus:outline-none focus:ring-1 focus:ring-rose-300 rounded"
                        placeholder="租金"
                        title="输入实际租金（元/月）"
                      />
                      <span className="text-rose-500 text-[10px]">/月</span>
                      {c.actualRent === undefined && (
                        <span className="text-[9px] text-muted-foreground ml-0.5 bg-muted px-1 rounded">估</span>
                      )}
                    </div>
                    <span className="text-muted-foreground text-[11px]">
                      通勤 ¥{c.commuteCostYuan}/月
                    </span>
                    <span className="text-teal-700 font-bold text-[11px] ml-auto">
                      合计 ¥{c.totalMonthlyCost.toLocaleString()}
                    </span>
                  </div>
                  {/* Amenities score */}
                  {c.amenitiesScore !== undefined && (
                    <div className="flex items-center gap-1.5 mt-2 text-[11px] flex-wrap">
                      <span className="text-amber-700 font-medium bg-amber-50 px-1.5 py-0.5 rounded">
                        配套 {c.amenitiesScore}分
                      </span>
                      {c.amenitiesDetails && c.amenitiesDetails.length > 0 && (
                        c.amenitiesDetails.filter(d => d.nearestDistance !== Infinity).map((d, i) => (
                          <span key={i} className="text-muted-foreground">
                            {d.icon} {Math.round(d.nearestDistance / 100) / 10}km
                          </span>
                        ))
                      )}
                    </div>
                  )}
                  {/* Commute times */}
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {c.commuteTimes.map((t, i) => {
                      const minTime = Math.min(...c.commuteTimes);
                      return (
                        <span key={i} className={`text-[10px] px-1.5 py-0.5 rounded ${
                          t === minTime
                            ? 'bg-blue-100 text-blue-700 font-medium'
                            : 'bg-muted/50 text-muted-foreground'
                        }`}>
                          →{points[i]?.name.slice(0, 4)} {formatCommuteTime(t)}
                        </span>
                      );
                    })}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Map */}
      <RentalMap
        points={points}
        candidates={communities.map(c => ({
          lat: c.lat,
          lng: c.lng,
          name: c.name,
          score: c.score,
          rent: c.estimatedRent,
          commuteTimes: c.commuteTimes,
          commuteMethods: c.commuteMethods,
          transitRoutes: c.transitRoutes,
          commuteCostYuan: c.commuteCostYuan,
          allCommuteTimes: c.allCommuteTimes,
          amenitiesScore: c.amenitiesScore,
          amenitiesDetails: c.amenitiesDetails,
        }))}
        selectedCandidate={selectedCommunity ? {
          lat: selectedCommunity.lat,
          lng: selectedCommunity.lng,
        } : null}
        enabledCommuteMethods={enabledCommuteMethods}
      />
    </div>
  );
}
