# GeoLife - 租房选址助手

<div align="center">

**基于高德地图 API 的智能租房选址工具**

[在线演示](https://geolife.dev.coze.site) · [问题反馈](https://github.com/yourusername/geolife/issues)

</div>

---

## 📖 简介

GeoLife 是一款帮助租房者选择最佳居住位置的智能工具。通过综合分析租金、通勤时间、周边配套设施等多个维度，为求职者、搬家者提供科学的租房选址建议。

### 核心痛点

- 🏢 多个工作地点，如何找到通勤最方便的住处？
- 💰 预算有限，如何在租金和通勤之间找到平衡？
- 🏥 周边是否有医院、地铁、商场等配套设施？
- 🤔 如何量化比较不同小区的优劣？

### 解决方案

GeoLife 通过多维度加权评分，帮你找到最适合的租房位置：

1. **多地点通勤分析**：支持添加多个工作地点，综合计算通勤时间
2. **租金预算筛选**：根据你的预算范围筛选合适的小区
3. **配套设施评估**：自动搜索周边的医院、地铁、商场、超市等设施
4. **智能评分排名**：综合考虑租金、通勤、配套设施的加权评分

## ✨ 功能特点

### 🗺️ 地图可视化
- 基于 Leaflet 和高德地图瓦片的交互式地图
- 小区标记按评分着色（绿色=高分，橙色=中等，红色=低分）
- 点击标记查看详细信息（租金、通勤时间、配套设施等）

### 🚗 多交通方式通勤
- 支持驾车、步行、骑行、地铁公交四种交通方式
- 自动选择最快的通勤方式
- 支持地铁公交路线详情（换乘次数、步行距离等）

### 🏥 周边配套设施
- 自动搜索 6 类配套设施：医院、地铁站、商场、超市、学校、公园
- 可自定义启用/禁用各类别
- 可调整各类别的权重偏好

### 📊 智能评分系统
- **三维度加权评分**：租金、通勤、配套设施
- **权重可调**：根据个人偏好调整各维度重要性
- **归一化处理**：确保评分公平可比

### ⚙️ 灵活配置
- 租金预算范围：1000-20000 元/月
- 推荐小区数量：10-500 个
- 通勤方式：可多选
- 配套设施：可自定义类别和权重

## 🚀 快速开始

### 环境要求

- Node.js 18+ 
- pnpm 8+

### 安装步骤

#### 1. 克隆项目

```bash
git clone https://github.com/yourusername/geolife.git
cd geolife
```

#### 2. 安装依赖

```bash
pnpm install
```

#### 3. 启动开发服务器

```bash
pnpm dev
```

#### 4. 打开浏览器

访问 `http://localhost:3000`

#### 5. 配置高德 API Key

**首次使用必须配置高德地图 API Key**

1. 访问 [高德开放平台](https://lbs.amap.com/)
2. 注册/登录账号
3. 进入"控制台" → "应用管理" → "我的应用"
4. 点击"创建新应用"
5. 添加 Key，服务平台选择 **"Web端(JS API)"**
6. 复制创建的 Key
7. 在网站的"设置"面板中粘贴 API Key

## 📖 使用指南

### 基本流程

1. **添加关注地点**
   - 在搜索框中输入工作地点地址
   - 从下拉列表中选择正确结果
   - 可添加多个工作地点（如：公司 A、公司 B）

2. **调整参数**
   - **租金预算**：设置期望的月租金范围
   - **通勤方式**：选择常用的交通方式（可多选）
   - **权重偏好**：调整租金、通勤、配套设施的重要性
   - **配套设施**：选择关注的设施类别和权重

3. **开始分析**
   - 点击"开始分析"按钮
   - 等待系统计算（通常需要 10-30 秒）

4. **查看结果**
   - **地图视图**：查看推荐小区的地理位置分布
   - **排名列表**：查看详细的小区排名和评分
   - **详细信息**：点击小区查看租金、通勤时间、配套设施等

### 评分算法说明

#### 通勤成本计算

```
通勤成本 = 通勤时间(小时) × 时薪 × 2(往返) × 22(工作日)
```

- 通勤时间：从高德 API 获取实际路线时间
- 时薪：用户自定义（默认 50 元/小时）
- 往返：每天上下班两次
- 工作日：每月 22 个工作日

#### 综合评分计算

```
综合评分 = 租金评分 × 租金权重% + 通勤评分 × 通勤权重% + 配套评分 × 配套权重%
```

- **租金评分**：租金越低，评分越高（0-100 分）
- **通勤评分**：通勤成本越低，评分越高（0-100 分）
- **配套评分**：设施越近，评分越高（0-100 分）

所有评分经过归一化处理，确保公平可比。

## 🛠️ 技术栈

| 类别 | 技术 |
|------|------|
| 框架 | Next.js 16 (App Router) |
| UI | React 19 + TypeScript 5 |
| 样式 | Tailwind CSS 4 + shadcn/ui |
| 地图 | Leaflet + 高德地图瓦片 |
| API | 高德地图 API（地理编码、路线规划、POI 搜索） |
| 包管理 | pnpm |

## 📁 项目结构

```
src/
├── app/
│   ├── layout.tsx              # 根布局
│   ├── page.tsx                # 首页（重定向到 /rental）
│   ├── rental/
│   │   └── page.tsx            # 租房选址主页面
│   └── api/
│       ├── geocode/            # 地理编码 API
│       └── transit/            # 公交路线 API
├── components/
│   ├── layout/
│   │   └── Header.tsx          # 顶部导航栏
│   └── map/
│       ├── MapView.tsx         # 地图视图（动态导入）
│       ├── RentalMapView.tsx   # 租房选址地图组件
│       └── SearchBox.tsx       # 地点搜索组件
└── lib/
    ├── geo.ts                  # 地理计算工具
    ├── geocoding.ts            # 地理编码服务
    ├── gaode-route.ts          # 高德路线规划
    └── amenities.ts            # 周边设施搜索
```

## 🚢 部署

### 部署到 Vercel（推荐）

1. 在 [Vercel](https://vercel.com/) 注册账号
2. 点击 "New Project"
3. 导入 GitHub 仓库
4. 点击 "Deploy"

Vercel 会自动检测 Next.js 项目并部署。

### 部署到 Netlify

1. 在 [Netlify](https://netlify.com/) 注册账号
2. 点击 "Add new site" → "Import an existing project"
3. 选择 GitHub 仓库
4. 构建设置：
   - Build command: `pnpm build`
   - Publish directory: `.next`
5. 点击 "Deploy site"

### 本地生产构建

```bash
pnpm build
pnpm start
```

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！

### 开发流程

1. Fork 本仓库
2. 创建特性分支 (`git checkout -b feature/AmazingFeature`)
3. 提交更改 (`git commit -m 'Add some AmazingFeature'`)
4. 推送到分支 (`git push origin feature/AmazingFeature`)
5. 提交 Pull Request

### 开发命令

```bash
# 安装依赖
pnpm install

# 启动开发服务器
pnpm dev

# 构建生产版本
pnpm build

# 运行生产版本
pnpm start

# TypeScript 类型检查
pnpm ts-check

# ESLint 检查
pnpm lint
```

## 📝 常见问题

### Q: 为什么需要高德 API Key？
A: 网站使用高德地图 API 进行地理编码、路线规划、POI 搜索等操作，需要 API Key 才能调用。

### Q: API Key 安全吗？
A: API Key 保存在浏览器的 localStorage 中，不会上传到服务器。建议在高德开放平台设置 Key 的调用额度限制，防止被盗用。

### Q: 支持哪些城市？
A: 支持高德地图覆盖的所有中国大陆城市，包括一线城市到县级市。

### Q: 租金数据准确吗？
A: 租金是根据位置估算的参考值，基于距离市中心的距离和小区档次估算。实际租金请以真实房源为准。

### Q: 通勤时间准确吗？
A: 通勤时间基于高德地图 API 的实时路线规划，考虑了实际路况。但实际通勤时间可能因出发时间、交通状况等因素有所不同。

### Q: 可以离线使用吗？
A: 不可以。需要联网调用高德地图 API 进行地理编码和路线规划。

### Q: 数据会保存吗？
A: 所有数据（包括 API Key、关注地点等）都保存在浏览器的 localStorage 中，不会上传到服务器。清除浏览器数据后会丢失。

## 📄 许可证

MIT License

## 🙏 致谢

- [高德地图](https://lbs.amap.com/) 提供地图和地理信息服务
- [Leaflet](https://leafletjs.com/) 提供开源地图库
- [Next.js](https://nextjs.org/) 提供优秀的 React 框架
- [shadcn/ui](https://ui.shadcn.com/) 提供精美的 UI 组件

## 📮 联系方式

- 问题反馈：[GitHub Issues](https://github.com/yourusername/geolife/issues)
- 邮箱：your-email@example.com

---

<div align="center">

**如果这个项目对你有帮助，请给个 Star ⭐ 支持一下！**

</div>
