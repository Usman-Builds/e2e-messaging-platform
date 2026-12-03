"use client";

import { useQuery } from "@tanstack/react-query";
import { ReactNode, useState } from "react";
import {
  FaEdit,
  FaEllipsisV,
  FaSearch,
  FaSignOutAlt,
  FaStar,
  FaUserFriends,
  FaUserPlus,
  FaUsers,
} from "react-icons/fa";
import { useChats } from "@/src/hooks/useChats";
import { AuthService } from "@/src/services/auth.service";
import { ChatsService } from "@/src/services/chats.service";
import { ContactsService } from "@/src/services/contacts.service";
import AddFriendModal from "../../modals/AddFriendModal";
import FriendRequestsModal from "../../modals/FriendRequestsModal";
import MessageListModal from "../../modals/MessageListModal";
import NewChatModal from "../../modals/NewChatModal";
import NewGroupModal from "../../modals/NewGroupModal";
import SearchModal from "../../modals/SearchModal";
import Menu, { MenuItem } from "../../ui/Menu";

type Dialog = "chat" | "group" | "add" | "requests" | "starred" | "search";

export default function ChatSidebarHeader() {
  const [dialog, setDialog] = useState<Dialog>();
  const close = () => setDialog(undefined);
  const chats = useChats();
  const requests = useQuery({
    queryKey: ["friend-requests"],
    queryFn: ContactsService.incomingRequests,
  });
  const starred = useQuery({
    queryKey: ["starred"],
    queryFn: ChatsService.starred,
    enabled: dialog === "starred",
  });
  const pending = requests.data?.length ?? 0;

  const item = (label: string, icon: ReactNode, open: Dialog) => (
    <MenuItem icon={icon} label={label} onClick={() => setDialog(open)} />
  );

  return (
    <div className="flex items-center justify-between border-b border-line px-4 py-2">
      <h2 className="text-lg font-semibold">Chats</h2>
      <div className="flex items-center">
        <button
          className="icon-btn"
          title="New chat"
          onClick={() => setDialog("chat")}
        >
          <FaEdit />
        </button>
        <button
          className="icon-btn"
          title="Search messages"
          onClick={() => setDialog("search")}
        >
          <FaSearch />
        </button>
        <Menu
          label="Chat menu"
          icon={
            <span className="relative">
              <FaEllipsisV />
              {pending > 0 && (
                <span className="absolute -right-2 -top-2 h-2 w-2 rounded-full bg-red-500" />
              )}
            </span>
          }
        >
          {item("New group", <FaUsers />, "group")}
          {item("Add a contact", <FaUserPlus />, "add")}
          {item(
            `Friend requests${pending ? ` (${pending})` : ""}`,
            <FaUserFriends />,
            "requests",
          )}
          {item("Starred messages", <FaStar />, "starred")}
          <MenuItem
            icon={<FaSignOutAlt />}
            label="Log out"
            danger
            onClick={AuthService.logout}
          />
        </Menu>
      </div>

      {dialog === "chat" && <NewChatModal onClose={close} />}
      {dialog === "group" && <NewGroupModal onClose={close} />}
      {dialog === "add" && <AddFriendModal onClose={close} />}
      {dialog === "requests" && <FriendRequestsModal onClose={close} />}
      {dialog === "search" && (
        <SearchModal chats={chats.data ?? []} onClose={close} />
      )}
      {dialog === "starred" && (
        <MessageListModal
          title="Starred messages"
          empty="Nothing starred yet"
          messages={starred.data}
          chats={chats.data ?? []}
          onClose={close}
        />
      )}
    </div>
  );
}
