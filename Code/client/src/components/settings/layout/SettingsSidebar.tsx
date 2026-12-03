"use client";

import { FaCheckDouble, FaEye, FaMoon, FaUsers } from "react-icons/fa";
import { useUpdateMe } from "@/src/hooks/useUpdateMe";
import type { Visibility } from "@/src/types/api";
import { useSession } from "../../providers/E2EProvider";
import ThemeSwitch from "../../ui/ThemeSwitch";
import ToggleSwitch from "../../ui/ToggleSwitch";
import SettingItem from "../ui/SettingItem";

const OPTIONS: [Visibility, string][] = [
  ["EVERYONE", "Everyone"],
  ["CONTACTS", "My contacts"],
  ["NOBODY", "Nobody"],
];

export default function SettingsSidebar() {
  const { me } = useSession();
  const update = useUpdateMe();

  const toggle = (key: "groupAdd" | "readReciepts" | "onlineStatus") => (
    <ToggleSwitch
      checked={me[key]}
      onChange={() => update("privacy", { [key]: !me[key] })}
    />
  );

  const visibility = (
    key: "lastSeenVisibility" | "avatarVisibility",
    label: string,
  ) => (
    <label className="block px-4 py-2 text-sm">
      {label}
      <select
        className="field mt-1"
        value={me[key]}
        onChange={(e) =>
          update("privacy", { [key]: e.target.value as Visibility })
        }
      >
        {OPTIONS.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <aside className="h-full w-80 shrink-0 overflow-y-auto border-r border-line bg-panel">
      <div className="border-b border-line px-4 py-3">
        <h2 className="text-lg font-semibold">Privacy</h2>
      </div>
      <SettingItem
        icon={<FaMoon />}
        title="Dark mode"
        description="Reduce eye strain"
        right={<ThemeSwitch />}
      />
      <SettingItem
        icon={<FaUsers />}
        title="Groups"
        description="Allow contacts to add you to groups"
        right={toggle("groupAdd")}
      />
      <SettingItem
        icon={<FaCheckDouble />}
        title="Read receipts"
        description="Show when you’ve read messages"
        right={toggle("readReciepts")}
      />
      <SettingItem
        icon={<FaEye />}
        title="Online status"
        description="Show when you are online"
        right={toggle("onlineStatus")}
      />
      {visibility("lastSeenVisibility", "Who can see my last seen")}
      {visibility("avatarVisibility", "Who can see my profile picture")}
    </aside>
  );
}
