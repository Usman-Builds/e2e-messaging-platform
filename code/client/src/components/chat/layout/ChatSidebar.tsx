"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  FaEllipsisV,
  FaSearch,
  FaSignOutAlt,
  FaStar,
  FaUserFriends,
  FaUsers,
} from "react-icons/fa";
import { MdAddComment } from "react-icons/md";
import { useChats } from "@/src/hooks/useChats";
import { AuthService } from "@/src/services/auth.service";
import { ContactsService } from "@/src/services/contacts.service";
import { useSession } from "../../providers/E2EProvider";
import FriendRequestsModal from "../../modals/FriendRequestsModal";
import MessageListModal from "../../modals/MessageListModal";
import SearchModal from "../../modals/SearchModal";
import Menu, { MenuItem } from "../../ui/Menu";
import { Column } from "../../ui/Panel";
import ChatList from "../ui/ChatList";
import NewChat from "../ui/NewChat";
import NewGroup from "../ui/NewGroup";

type View = "chat" | "group" | "requests" | "starred" | "search";

export default function ChatSidebar() {
  const [view, setView] = useState<View>();
  const close = () => setView(undefined);
  const { messenger } = useSession();
  const chats = useChats();
  const requests = useQuery({
    queryKey: ["friend-requests"],
    queryFn: ContactsService.incomingRequests,
  });
  const starred = useQuery({
    queryKey: ["starred"],
    queryFn: () => messenger.starred(),
    networkMode: "always",
    enabled: view === "starred",
  });
  const pending = requests.data?.length ?? 0;

  if (view === "chat") {
    return <NewChat onBack={close} onGroup={() => setView("group")} />;
  }
  if (view === "group") {
    return <NewGroup onBack={() => setView("chat")} onDone={close} />;
  }

  return (
    <>
      <Column
        title="Chats"
        actions={
          <>
            <button
              className="icon-btn"
              title="New chat"
              onClick={() => setView("chat")}
            >
              <MdAddComment size={21} />
            </button>
            <Menu
              label="Chat menu"
              icon={
                <span className="relative">
                  <FaEllipsisV />
                  {pending > 0 && (
                    <span className="absolute -right-2 -top-1 h-2.5 w-2.5 rounded-full bg-badge" />
                  )}
                </span>
              }
            >
              <MenuItem
                icon={<FaUsers />}
                label="New group"
                onClick={() => setView("group")}
              />
              <MenuItem
                icon={<FaUserFriends />}
                label={`Friend requests${pending ? ` (${pending})` : ""}`}
                onClick={() => setView("requests")}
              />
              <MenuItem
                icon={<FaStar />}
                label="Starred messages"
                onClick={() => setView("starred")}
              />
              <MenuItem
                icon={<FaSearch />}
                label="Search messages"
                onClick={() => setView("search")}
              />
              <MenuItem
                icon={<FaSignOutAlt />}
                label="Log out"
                onClick={AuthService.logout}
              />
            </Menu>
          </>
        }
      >
        <ChatList />
      </Column>
      {view === "requests" && <FriendRequestsModal onClose={close} />}
      {view === "search" && (
        <SearchModal chats={chats.data ?? []} onClose={close} />
      )}
      {view === "starred" && (
        <MessageListModal
          title="Starred messages"
          empty="Nothing starred yet"
          messages={starred.data}
          chats={chats.data ?? []}
          onClose={close}
        />
      )}
    </>
  );
}
