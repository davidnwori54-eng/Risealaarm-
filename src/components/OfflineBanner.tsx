import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 left-4 right-4 z-40 mx-auto flex max-w-md items-center justify-center gap-2.5 rounded-2xl border border-[#FFB800]/35 bg-[#1B170A]/95 px-4 py-3 text-xs font-medium text-[#FFD166] backdrop-blur-md lg:bottom-6"
    >
      <WifiOff className="h-4 w-4 shrink-0" />
      <span>Offline mode — alarms keep working while RiseUp is open.</span>
    </div>
  );
};
