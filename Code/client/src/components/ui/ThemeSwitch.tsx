"use client";

import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { UserService } from "@/src/services/user.service";
import ToggleSwitch from "./ToggleSwitch";

const never = () => () => {};

export default function ThemeSwitch() {
  // false during server rendering, true in the browser
  const mounted = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  const { resolvedTheme, setTheme } = useTheme();

  if (!mounted) return <div className="h-5 w-10" />;

  const isDark = resolvedTheme === "dark";

  return (
    <ToggleSwitch
      checked={isDark}
      onChange={() => {
        setTheme(isDark ? "light" : "dark");
        void UserService.settings("theme", { darkMode: !isDark }).catch(
          () => undefined,
        );
      }}
    />
  );
}
