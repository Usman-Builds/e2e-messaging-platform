"use client";

import { usePathname } from "next/navigation";
import { ReactNode } from "react";
import Panes from "../../ui/Panes";
import ChatSidebar from "./ChatSidebar";

export default function ChatLayout({ children }: { children: ReactNode }) {
  const open = usePathname() !== "/chats";
  return (
    <Panes side={<ChatSidebar />} open={open}>
      {children}
    </Panes>
  );
}
