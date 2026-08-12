import type { Metadata } from 'next';
import { Inspector } from 'react-dev-inspector';
import './globals.css';
import { Header } from '@/components/layout/Header';

export const metadata: Metadata = {
  title: 'GeoLife - 租房选址助手',
  description:
    '基于高德地图 API 的智能租房选址工具，多地点通勤分析、租金预算筛选、周边配套设施评估',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const isDev = process.env.COZE_PROJECT_ENV === 'DEV';

  return (
    <html lang="zh-CN">
      <body className="antialiased">
        {isDev && <Inspector />}
        <Header />
        <main>{children}</main>
      </body>
    </html>
  );
}
