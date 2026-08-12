# AGENTS.md

## 项目概览

GeoLife - 租房选址助手，基于高德地图 API 的智能租房选址工具。

### 核心功能
**租房选址** (`/rental`) - 多地点通勤 + 租金权重分析 + 周边配套设施评估

## 技术栈

- Next.js 16 (App Router) + React 19 + TypeScript 5
- Tailwind CSS 4 + shadcn/ui
- Leaflet + 高德地图瓦片 (地图渲染)
- 高德地图 API (地理编码、路线规划、POI 搜索)

## 目录结构

```
src/
├── app/
│   ├── layout.tsx              # 根布局（Header 导航）
│   ├── page.tsx                # 首页（重定向到 /rental）
│   ├── globals.css             # 全局样式 + Leaflet CSS
│   └── rental/page.tsx         # 租房选址页
├── components/
│   ├── layout/Header.tsx       # 顶部导航栏
│   └── map/
│       ├── MapView.tsx         # 动态导入封装（SSR: false）
│       ├── RentalMapView.tsx   # 租房选址地图视图
│       └── SearchBox.tsx       # 地点搜索组件（高德 API）
└── lib/
    ├── geo.ts                  # 距离计算（Haversine）、格式化
    ├── gaode-route.ts          # 高德路线规划 API 客户端
    ├── geocoding.ts            # 高德地理编码 + POI 搜索
    └── amenities.ts            # 周边设施搜索服务（医院/地铁/商场/超市）
```

## 关键说明

- **高德 API 集成**：所有地图服务通过高德 API 实现，需要用户配置 API Key
- **Leaflet SSR**：地图组件通过 `dynamic import` + `ssr: false` 加载，避免 SSR 问题
- **租房选址功能**：
  - 多关注点通勤时间计算（驾车/步行/骑行/地铁公交）
  - 租金预算筛选和权重分析
  - 周边配套设施评估（医院、地铁站、商场、超市、学校、公园）
  - 配套设施评分：基于各类别最近距离的综合评分
- **通勤成本公式**：通勤时间 (h) × 时薪 × 2(往返) × 22(工作日)

## 开发命令

- `pnpm dev` - 启动开发服务器
- `pnpm build` - 构建生产版本
- `pnpm ts-check` - TypeScript 类型检查
- `pnpm lint` - ESLint 检查
