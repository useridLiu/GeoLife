// 周边配套设施搜索服务
// 使用高德 POI API 搜索医院、地铁站、商场、超市等设施

import { getGaodeKey } from './geocoding';

export interface Amenity {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  type: string;
  typeName: string;
}

export interface AmenityCategory {
  id: string;
  name: string;
  icon: string;
  types: string[]; // Gaode POI type codes
  keywords: string[];
}

// 预设的设施类别
export const AMENITY_CATEGORIES: AmenityCategory[] = [
  {
    id: 'hospital',
    name: '医院',
    icon: '🏥',
    types: ['090100', '090101', '090102'], // 综合医院、专科医院
    keywords: ['医院', '卫生院', '诊所'],
  },
  {
    id: 'subway',
    name: '地铁站',
    icon: '🚇',
    types: ['150104'], // 地铁站
    keywords: ['地铁站', '地铁'],
  },
  {
    id: 'mall',
    name: '商场',
    icon: '🛍️',
    types: ['060400', '060401', '060402'], // 购物中心、百货商场
    keywords: ['商场', '购物中心', '百货'],
  },
  {
    id: 'supermarket',
    name: '超市',
    icon: '🛒',
    types: ['060200', '060201'], // 超市、便利店
    keywords: ['超市', '便利店', '大卖场'],
  },
  {
    id: 'school',
    name: '学校',
    icon: '🏫',
    types: ['140100', '140101', '140102'], // 幼儿园、小学、中学
    keywords: ['学校', '幼儿园', '小学', '中学'],
  },
  {
    id: 'park',
    name: '公园',
    icon: '🌳',
    types: ['110100', '110101'], // 公园、广场
    keywords: ['公园', '广场', '绿地'],
  },
];

interface GaodePOI {
  id: string;
  name: string;
  address: string;
  location: string;
  type: string;
  typename: string;
}

/**
 * 搜索指定类别的周边设施
 */
export async function searchAmenities(
  city: string,
  category: AmenityCategory,
  maxResults: number = 50
): Promise<Amenity[]> {
  const key = getGaodeKey();
  if (!key) return [];

  const allResults: Amenity[] = [];
  const seen = new Set<string>();

  // 按关键词分别搜索，合并结果
  for (const keyword of category.keywords) {
    if (allResults.length >= maxResults) break;

    const query: Record<string, string> = {
      key,
      keywords: keyword,
      city,
      output: 'json',
      offset: '25',
      extensions: 'all',
      types: category.types.join('|'),
    };

    // 分页获取
    for (let page = 1; page <= 3; page++) {
      if (allResults.length >= maxResults) break;

      query.page = String(page);
      const url = `https://restapi.amap.com/v3/place/text?${new URLSearchParams(query)}`;

      try {
        const res = await fetch(url);
        if (!res.ok) break;

        const data = await res.json();
        if (data.status !== '1' || !data.pois || data.pois.length === 0) break;

        const pois = data.pois as GaodePOI[];
        for (const poi of pois) {
          if (allResults.length >= maxResults) break;

          const [lng, lat] = poi.location.split(',').map(Number);
          const amenity: Amenity = {
            id: poi.id,
            name: poi.name,
            address: poi.address || '',
            lat,
            lng,
            type: poi.type,
            typeName: poi.typename || category.name,
          };

          // 去重
          const key = `${lat.toFixed(6)},${lng.toFixed(6)}`;
          if (!seen.has(key)) {
            seen.add(key);
            allResults.push(amenity);
          }
        }

        if (pois.length < 25) break; // 没有更多数据
      } catch (error) {
        console.error(`Failed to search ${keyword}:`, error);
        break;
      }
    }
  }

  return allResults.slice(0, maxResults);
}

/**
 * 批量搜索所有类别的设施
 */
export async function searchAllAmenities(
  city: string,
  categories: AmenityCategory[] = AMENITY_CATEGORIES,
  maxPerCategory: number = 50
): Promise<Map<string, Amenity[]>> {
  const results = new Map<string, Amenity[]>();

  // 并行搜索所有类别
  const promises = categories.map(async (category) => {
    const amenities = await searchAmenities(city, category, maxPerCategory);
    results.set(category.id, amenities);
  });

  await Promise.all(promises);

  return results;
}
