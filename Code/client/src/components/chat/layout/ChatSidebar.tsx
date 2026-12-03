"use client";

import ChatList from "../ui/ChatList";
import ChatSidebarHeader from "../ui/ChatSidebarHeader";

export default function ChatSidebar() {
  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-r border-line bg-panel">
      <ChatSidebarHeader />
      <ChatList />
    </aside>
  );
}
