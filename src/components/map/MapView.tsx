'use client';

import dynamic from 'next/dynamic';

// Dynamic import with SSR disabled for Leaflet map components
export const RentalMap = dynamic(() => import('./RentalMapView'), {
  ssr: false,
  loading: () => (
    <div className="flex-1 flex items-center justify-center bg-muted/30">
      <div className="text-center">
        <div className="h-8 w-8 border-3 border-teal-700/30 border-t-teal-700 rounded-full animate-spin mx-auto mb-3" />
        <p className="text-sm text-muted-foreground">加载地图中...</p>
      </div>
    </div>
  ),
});
