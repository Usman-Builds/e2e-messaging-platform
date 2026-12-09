"use client";

import { FaCheckDouble, FaEye, FaUsers } from "react-icons/fa";
import { useUpdateMe } from "@/src/hooks/useUpdateMe";
import type { Visibility } from "@/src/types/api";
import { useSession } from "../../providers/E2EProvider";
import ToggleSwitch from "../../ui/ToggleSwitch";
import SettingItem from "./SettingItem";

const OPTIONS: [Visibility, string][] = [
  ["EVERYONE", "Everyone"],
  ["CONTACTS", "My contacts"],
  ["NOBODY", "Nobody"],
];

export default function PrivacySettings() {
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
    <label className="block px-6 py-3 text-sm">
      {label}
      <select
        className="field mt-2"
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
    <>
      <p className="px-6 py-3 text-sm text-accent">Who can see my info</p>
      {visibility("lastSeenVisibility", "Who can see my last seen")}
      {visibility("avatarVisibility", "Who can see my profile picture")}
      <SettingItem
        icon={<FaEye />}
        title="Online status"
        description="Show when you are online"
        right={toggle("onlineStatus")}
      />
      <SettingItem
        icon={<FaCheckDouble />}
        title="Read receipts"
        description="Show when you’ve read messages"
        right={toggle("readReciepts")}
      />
      <SettingItem
        icon={<FaUsers />}
        title="Groups"
        description="Allow contacts to add you to groups"
        right={toggle("groupAdd")}
      />
    </>
  );
}
