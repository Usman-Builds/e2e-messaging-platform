"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  FaAddressBook,
  FaCircleNotch,
  FaCog,
  FaComments,
  FaPhone,
  FaUser,
} from "react-icons/fa";
import { useChats } from "@/src/hooks/useChats";

const navItems = [
  { label: "Chats", icon: FaComments, path: "/chats" },
  { label: "Contacts", icon: FaAddressBook, path: "/contacts" },
  { label: "Status", icon: FaCircleNotch, path: "/status" },
  { label: "Calls", icon: FaPhone, path: "/calls" },
  { label: "Profile", icon: FaUser, path: "/profile" },
  { label: "Settings", icon: FaCog, path: "/settings" },
];

export default function AppNav() {
  const pathname = usePathname();
  const unread = useChats().data?.reduce((n, c) => n + c.unreadCount, 0) ?? 0;

  return (
    <nav className="flex w-16 shrink-0 flex-col items-center gap-3 border-r border-line bg-bg py-4">
      {navItems.map(({ label, icon: Icon, path }) => {
        const active = pathname.startsWith(path);
        return (
          <Link
            key={label}
            href={path}
            title={label}
            aria-label={label}
            className={`relative rounded-xl p-3 transition hover:bg-black/5 dark:hover:bg-white/10 ${active ? "bg-bubble-in text-accent" : "text-muted"}`}
          >
            <Icon size={20} />
            {path === "/chats" && unread > 0 && (
              <span className="absolute right-0 top-0 rounded-full bg-accent px-1.5 text-[10px] text-white">
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
