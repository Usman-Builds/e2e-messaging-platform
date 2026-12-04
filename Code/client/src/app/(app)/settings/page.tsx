"use client";

import Link from "next/link";
import { ReactNode, useState } from "react";
import {
  FaBell,
  FaCog,
  FaDesktop,
  FaKey,
  FaLock,
  FaMoon,
  FaSignOutAlt,
} from "react-icons/fa";
import { useSession } from "@/src/components/providers/E2EProvider";
import LinkedDevices from "@/src/components/settings/ui/LinkedDevices";
import NotificationSettings from "@/src/components/settings/ui/NotificationSettings";
import PrivacySettings from "@/src/components/settings/ui/PrivacySettings";
import SecuritySettings from "@/src/components/settings/ui/SecuritySettings";
import SettingItem from "@/src/components/settings/ui/SettingItem";
import Avatar from "@/src/components/ui/Avatar";
import EmptyState from "@/src/components/ui/EmptyState";
import Panes from "@/src/components/ui/Panes";
import { Column } from "@/src/components/ui/Panel";
import ThemeSwitch from "@/src/components/ui/ThemeSwitch";
import { AuthService } from "@/src/services/auth.service";

const SECTIONS = {
  account: "Account",
  devices: "Linked devices",
  privacy: "Privacy",
  notifications: "Notifications",
};
type Section = keyof typeof SECTIONS;

export default function SettingsPage() {
  const { me } = useSession();
  const [section, setSection] = useState<Section>();

  const entry = (id: Section, icon: ReactNode, description: string) => (
    <button
      className="block w-full text-left hover:bg-hover"
      onClick={() => setSection(id)}
    >
      <SettingItem icon={icon} title={SECTIONS[id]} description={description} />
    </button>
  );

  const list = section ? (
    <Column title={SECTIONS[section]} onBack={() => setSection(undefined)}>
      <div className="scroll pb-4">
        {section === "privacy" && <PrivacySettings />}
        {section !== "privacy" && (
          <div className="flex flex-col gap-4 px-4">
            {section === "account" && <SecuritySettings />}
            {section === "devices" && <LinkedDevices />}
            {section === "notifications" && <NotificationSettings />}
          </div>
        )}
      </div>
    </Column>
  ) : (
    <Column title="Settings">
      <div className="scroll">
        <Link href="/profile" className="row !px-5">
          <Avatar name={me.name} src={me.avatar} size="lg" />
          <span className="min-w-0">
            <span className="block truncate text-lg">{me.name}</span>
            <span className="block truncate text-sm text-muted">
              {me.bio || `@${me.username}`}
            </span>
          </span>
        </Link>
        {entry("account", <FaKey />, "Password, two-factor, delete account")}
        {entry("devices", <FaDesktop />, "See, link and remove your devices")}
        {entry("privacy", <FaLock />, "Last seen, read receipts, groups")}
        {entry("notifications", <FaBell />, "Messages, groups, email and SMS")}
        <SettingItem
          icon={<FaMoon />}
          title="Dark mode"
          description="Reduce eye strain"
          right={<ThemeSwitch />}
        />
        <button
          className="block w-full text-left text-red-500 hover:bg-hover"
          onClick={AuthService.logout}
        >
          <SettingItem icon={<FaSignOutAlt />} title="Log out" />
        </button>
      </div>
    </Column>
  );

  return (
    <Panes side={list}>
      <EmptyState
        icon={<FaCog size={90} />}
        title="Settings"
        text="Manage your account, privacy and notifications from the list on the left."
      />
    </Panes>
  );
}
