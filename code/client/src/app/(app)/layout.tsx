"use client";

import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { ReactNode, useEffect } from "react";
import AuthGuard from "@/src/components/guards/AuthGuard";
import AppNav from "@/src/components/layout/AppNav";
import { ConfirmHost } from "@/src/components/ui/Confirm";
import CallProvider from "@/src/components/providers/CallProvider";
import E2EProvider from "@/src/components/providers/E2EProvider";
import RealtimeProvider from "@/src/components/providers/RealtimeProvider";
import { useAuth } from "@/src/hooks/useAuth";

function Shell({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { setTheme } = useTheme();
  const darkMode = user?.darkMode;
  // an open conversation takes the whole narrow screen
  const inChat = /^\/chats\/\d+/.test(usePathname());

  // a device with no theme choice of its own follows the account
  useEffect(() => {
    if (darkMode !== undefined && !localStorage.getItem("theme")) {
      setTheme(darkMode ? "dark" : "light");
    }
  }, [darkMode, setTheme]);

  if (!user) return null;
  return (
    <E2EProvider me={user}>
      <RealtimeProvider>
        <CallProvider>
          <div className="flex h-dvh flex-col overflow-hidden pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] md:flex-row">
            <AppNav hidden={inChat} />
            <div className="flex min-h-0 min-w-0 flex-1">{children}</div>
          </div>
          <ConfirmHost />
        </CallProvider>
      </RealtimeProvider>
    </E2EProvider>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard requireUsername>
      <Shell>{children}</Shell>
    </AuthGuard>
  );
}
