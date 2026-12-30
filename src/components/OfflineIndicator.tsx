import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="no-print fixed top-14 left-1/2 -translate-x-1/2 z-[90] flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg max-w-[calc(100vw-2rem)]"
    >
      <WifiOff size={14} className="shrink-0" />
      <span className="truncate">Đang ngoại tuyến — Vẫn xem được hồ sơ đã lưu</span>
    </div>
  );
};
