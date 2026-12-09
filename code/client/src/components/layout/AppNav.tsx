"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ReactNode } from "react";
import {
  FaAddressBook,
  FaCircleNotch,
  FaCog,
  FaCommentAlt,
  FaPhone,
} from "react-icons/fa";
import { useChats } from "@/src/hooks/useChats";
import { useSession } from "../providers/E2EProvider";
import Avatar from "../ui/Avatar";
import Notifications from "./Notifications";

/** The icon rail: down the side, or along the bottom on narrow screens. */
export default function AppNav({ hidden }: { hidden?: boolean }) {
  const pathname = usePathname();
  const { me } = useSession();
  const unread = useChats().data?.filter((c) => c.unreadCount > 0).length ?? 0;

  const item = (path: string, label: string, icon: ReactNode) => (
    <Link
      href={path}
      title={label}
      aria-label={label}
      className={`relative flex h-10 w-10 items-center justify-center rounded-full transition ${pathname.startsWith(path) ? "bg-black/10 text-fg dark:bg-white/10" : "text-muted hover:bg-black/5 dark:hover:bg-white/5"}`}
    >
      {icon}
      {path === "/chats" && unread > 0 && (
        <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-badge px-1 text-center text-[11px] font-semibold leading-[18px] text-white dark:text-[#111b21]">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </Link>
  );

  return (
    <nav
      className={`order-last flex shrink-0 items-center justify-around border-t border-line bg-header pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-2 md:order-first md:w-16 md:flex-col md:justify-start md:gap-2 md:border-r md:border-t-0 md:py-3 short:md:gap-0.5 short:md:py-1 ${hidden ? "hidden md:flex" : ""}`}
    >
      {item("/chats", "Chats", <FaCommentAlt size={19} />)}
      {item("/calls", "Calls", <FaPhone size={19} />)}
      {item("/status", "Status", <FaCircleNotch size={20} />)}
      {item("/contacts", "Contacts", <FaAddressBook size={20} />)}
      <div className="contents md:mt-auto md:flex md:flex-col md:items-center md:gap-2 short:md:gap-0.5">
        <Notifications />
        {item("/settings", "Settings", <FaCog size={20} />)}
        <Link
          href="/profile"
          title="Profile"
          aria-label="Profile"
          className={`rounded-full p-0.5 ${pathname.startsWith("/profile") ? "ring-2 ring-accent" : ""}`}
        >
          <Avatar name={me.name} src={me.avatar} size="sm" />
        </Link>
      </div>
    </nav>
  );
}
