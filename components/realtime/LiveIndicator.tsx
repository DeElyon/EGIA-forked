"use client";

import { Wifi, WifiOff } from "lucide-react";
import { usePathname } from "next/navigation";
import { FloatingPortal } from "@/components/floating/FloatingPortal";
import { useRealtime } from "./RealtimeProvider";

export function LiveIndicator() {
  const { isOnline, status } = useRealtime();
  const pathname = usePathname();
  const connected = isOnline && status === "SUBSCRIBED";
  const offline = !isOnline;
  const label = offline ? "Offline" : connected ? "Live data connected" : "Connecting…";

  return (
    <FloatingPortal>
      <div
        role="status"
        aria-live="polite"
        data-state={offline ? "offline" : connected ? "connected" : "connecting"}
        data-dashboard={pathname?.startsWith('/dashboard/') || undefined}
        className="live-connection-pill"
      >
        <div className="flex items-center justify-center">
          {offline ? (
            <WifiOff className="h-4 w-4 text-rose-500 transition-all duration-300" />
          ) : (
            <Wifi className={`h-4 w-4 transition-all duration-300 ${connected ? 'text-emerald-600' : 'text-amber-500'}`} />
          )}
        </div>
        <span
          className={`tracking-wide transition-colors duration-300 ${
            offline ? "text-rose-700 dark:text-rose-300" : connected ? "text-emerald-800 dark:text-emerald-300" : "text-amber-800 dark:text-amber-300"
          }`}
        >
          {label}
        </span>
        <div className="relative flex h-2 w-2">
          {connected && (
            <span className="status-pulse absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" aria-hidden="true"></span>
          )}
          <span
            className={`relative inline-flex rounded-full h-2 w-2 transition-all duration-300 ${
              offline ? "bg-rose-500" : connected ? "bg-emerald-500" : "bg-amber-500"
            }`}
          />
        </div>
      </div>
    </FloatingPortal>
  );
}
