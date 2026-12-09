"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { ReactNode, useState } from "react";
import {
  FaBan,
  FaChevronDown,
  FaRegStar,
  FaSignOutAlt,
  FaStar,
  FaTrash,
  FaUserMinus,
  FaUserPlus,
} from "react-icons/fa";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { useContacts } from "@/src/hooks/useChats";
import { smallPicture } from "@/src/lib/picture";
import { chatAvatar, chatName, peerOf, presence } from "@/src/lib/format";
import { ChatsService } from "@/src/services/chats.service";
import { ContactsService } from "@/src/services/contacts.service";
import type { Chat } from "@/src/types/api";
import { useSession } from "../providers/E2EProvider";
import ActionRow from "../ui/ActionRow";
import Avatar from "../ui/Avatar";
import { ask } from "../ui/Confirm";
import Editable from "../ui/Editable";
import Menu, { MenuItem } from "../ui/Menu";
import Modal from "../ui/Modal";
import { SidePanel } from "../ui/Panel";
import PicturePicker from "../ui/PicturePicker";
import VerifyContact from "./VerifyContact";

const ROLES = { OWNER: "Owner", ADMIN: "Admin" } as const;

function useAction() {
  const client = useQueryClient();
  return async (work: () => Promise<unknown>, done?: () => void) => {
    try {
      await work();
      await client.invalidateQueries({ queryKey: ["chats"] });
      await client.invalidateQueries({ queryKey: ["contacts"] });
      done?.();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
}

/** A block of the panel, set off from the one above. */
function Section({ children }: { children: ReactNode }) {
  return (
    <section className="-mx-4 flex flex-col border-t-8 border-bg py-2">
      {children}
    </section>
  );
}

function Header({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 pb-2 text-center">
      {children}
    </div>
  );
}

function DirectInfo({ chat, onClose }: { chat: Chat; onClose: () => void }) {
  const { me } = useSession();
  const act = useAction();
  const router = useRouter();
  const peer = peerOf(chat, me.id);
  const contact = useContacts().data?.find((c) => c.id === peer?.id);
  if (!peer) return <p className="text-muted">This account was deleted.</p>;
  const leave = () => {
    onClose();
    router.push("/chats");
  };

  const remove = async () => {
    const sure = await ask({
      title: `Remove ${peer.name}?`,
      message: "They are removed from your contacts.",
      action: "Remove",
      danger: true,
    });
    if (sure) await act(() => ContactsService.remove(peer.id), leave);
  };

  const block = async () => {
    const sure = await ask({
      title: `Block ${peer.name}?`,
      message: "You will not be able to message or call each other.",
      action: "Block",
      danger: true,
    });
    if (sure) await act(() => ContactsService.block(peer.id), leave);
  };

  return (
    <>
      <Header>
        <Avatar size="xl" name={peer.name} src={peer.avatar} />
        <h3 className="text-2xl font-light">{peer.name}</h3>
        <p className="text-sm text-muted">@{peer.username}</p>
        <p className="text-xs text-muted">{presence(peer)}</p>
      </Header>
      {peer.status && (
        <Section>
          <div className="px-6 py-2">
            <p className="text-sm text-accent">About</p>
            <p className="break-words">{peer.status}</p>
          </div>
        </Section>
      )}
      <Section>
        <div className="px-4 py-2">
          <VerifyContact peer={peer} />
        </div>
      </Section>
      <Section>
        {contact && (
          <>
            <ActionRow
              icon={contact.favorite ? <FaStar /> : <FaRegStar />}
              label={contact.favorite ? "Remove favorite" : "Add to favorites"}
              onClick={() =>
                act(() =>
                  ContactsService.setPreference(peer.id, {
                    favorite: !contact.favorite,
                  }),
                )
              }
            />
            <ActionRow
              danger
              icon={<FaUserMinus />}
              label="Remove contact"
              onClick={remove}
            />
          </>
        )}
        <ActionRow danger icon={<FaBan />} label="Block" onClick={block} />
      </Section>
    </>
  );
}

function AddMember({ chat, onClose }: { chat: Chat; onClose: () => void }) {
  const { messenger } = useSession();
  const act = useAction();
  const contacts = useContacts();
  const [busy, setBusy] = useState(false);
  const members = new Set(chat.participants.map((p) => p.user.id));
  const addable = contacts.data?.filter((c) => !members.has(c.id)) ?? [];

  const add = async (userId: number) => {
    setBusy(true);
    await act(async () => {
      await ChatsService.addMember(chat.id, userId);
      await messenger.establish(chat.id, [userId]);
    }, onClose);
    setBusy(false);
  };

  return (
    <Modal title="Add member" onClose={onClose}>
      {busy && <p className="text-sm text-muted">Adding...</p>}
      {!busy && addable.length === 0 && (
        <p className="text-sm text-muted">
          Everyone in your contacts is already in this group.
        </p>
      )}
      <div className="-mx-5 flex flex-col">
        {!busy &&
          addable.map((c) => (
            <button
              key={c.id}
              type="button"
              className="row !px-5"
              onClick={() => add(c.id)}
            >
              <Avatar size="sm" name={c.name} src={c.avatar} />
              <span className="truncate">{c.name}</span>
            </button>
          ))}
      </div>
    </Modal>
  );
}

function Members({ chat }: { chat: Chat }) {
  const { me, messenger } = useSession();
  const act = useAction();
  const [adding, setAdding] = useState(false);
  const role = chat.me.role;
  const admin = role !== "MEMBER";

  const remove = async (userId: number, name: string) => {
    const sure = await ask({
      title: `Remove ${name}?`,
      message: "They get none of the messages sent from now on.",
      action: "Remove",
      danger: true,
    });
    if (!sure) return;
    await act(async () => {
      await ChatsService.removeMember(chat.id, userId);
      // new keys that the removed member never sees
      await messenger.reconcile(chat.id);
    });
  };

  return (
    <Section>
      <p className="px-6 py-2 text-sm text-muted">
        {chat.participants.length} members
      </p>
      {admin && (
        <button
          type="button"
          className="row !px-6"
          onClick={() => setAdding(true)}
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-white">
            <FaUserPlus aria-hidden />
          </span>
          Add member
        </button>
      )}
      {chat.participants.map(({ user, role: theirs }) => {
        const self = user.id === me.id;
        const promotable = !self && admin && theirs === "MEMBER";
        const demotable = !self && role === "OWNER" && theirs === "ADMIN";
        const removable =
          !self &&
          admin &&
          theirs !== "OWNER" &&
          !(theirs === "ADMIN" && role !== "OWNER");
        return (
          <div
            key={user.id}
            data-member={user.username}
            className="flex min-h-14 items-center gap-3 py-2 pl-6 pr-3 hover:bg-hover"
          >
            <Avatar name={user.name} src={user.avatar} size="sm" />
            <span className="min-w-0 flex-1 truncate">
              {self ? "You" : user.name}
            </span>
            {theirs !== "MEMBER" && (
              <span className="rounded border border-accent/40 px-1.5 py-0.5 text-[11px] text-accent">
                {ROLES[theirs]}
              </span>
            )}
            {/* the space is kept so that role labels line up */}
            <div className="flex w-10 justify-center">
              {(promotable || demotable || removable) && (
                <Menu
                  label={`Manage ${user.name}`}
                  icon={<FaChevronDown size={14} />}
                >
                  {(promotable || demotable) && (
                    <MenuItem
                      label={
                        promotable ? "Make group admin" : "Dismiss as admin"
                      }
                      onClick={() =>
                        act(() =>
                          ChatsService.setAdmin(chat.id, user.id, promotable),
                        )
                      }
                    />
                  )}
                  {removable && (
                    <MenuItem
                      danger
                      label="Remove from group"
                      onClick={() => remove(user.id, user.name)}
                    />
                  )}
                </Menu>
              )}
            </div>
          </div>
        );
      })}
      {adding && <AddMember chat={chat} onClose={() => setAdding(false)} />}
    </Section>
  );
}

function GroupInfo({ chat, onClose }: { chat: Chat; onClose: () => void }) {
  const { me, messenger } = useSession();
  const act = useAction();
  const router = useRouter();
  const [uploading, setUploading] = useState(false);
  const role = chat.me.role;
  const admin = role !== "MEMBER";
  const name = chatName(chat, me.id);
  const leave = () => {
    onClose();
    router.push("/chats");
  };

  /**
   * Group details travel to the members as an encrypted message. Only what is
   * being changed is passed: the name on screen may be a moment out of date.
   */
  const change = (details: {
    name?: string;
    description?: string;
    avatar?: string;
  }) => messenger.setDetails(chat.id, details);

  const changePicture = async (file: File) => {
    setUploading(true);
    await act(async () => change({ avatar: await smallPicture(file) }));
    setUploading(false);
  };

  const exit = async () => {
    const sure = await ask({
      title: "Leave this group?",
      message: "Its messages are removed from this device.",
      action: "Leave",
      danger: true,
    });
    if (!sure) return;
    await act(async () => {
      await ChatsService.removeMember(chat.id, me.id);
      await messenger.forget(chat.id);
    }, leave);
  };

  const destroy = async () => {
    const sure = await ask({
      title: "Delete this group?",
      message: "It is deleted for everyone. This cannot be undone.",
      action: "Delete",
      danger: true,
    });
    if (!sure) return;
    await act(async () => {
      await ChatsService.deleteGroup(chat.id);
      await messenger.forget(chat.id);
    }, leave);
  };

  return (
    <>
      <Header>
        {admin ? (
          <PicturePicker
            group
            name={name}
            src={chatAvatar(chat, me.id)}
            busy={uploading}
            onPick={changePicture}
          />
        ) : (
          <Avatar size="xl" group name={name} src={chatAvatar(chat, me.id)} />
        )}
        {!admin && <h3 className="text-2xl font-light">{name}</h3>}
      </Header>
      {(admin || chat.description) && (
        <Section>
          <div className="flex flex-col gap-3 py-2 pl-6 pr-3">
            {admin ? (
              <>
                <Editable
                  required
                  label="Group name"
                  value={chat.name ?? ""}
                  maxLength={80}
                  onSave={(next) => act(() => change({ name: next }))}
                />
                <Editable
                  label="Description"
                  value={chat.description ?? ""}
                  placeholder="Add a group description"
                  maxLength={500}
                  onSave={(description) => act(() => change({ description }))}
                />
              </>
            ) : (
              <div>
                <p className="text-sm text-accent">Description</p>
                <p className="break-words">{chat.description}</p>
              </div>
            )}
          </div>
        </Section>
      )}
      <Members chat={chat} />
      <Section>
        <ActionRow
          danger
          icon={<FaSignOutAlt />}
          label="Leave group"
          onClick={exit}
        />
        {role === "OWNER" && (
          <ActionRow
            danger
            icon={<FaTrash />}
            label="Delete group"
            onClick={destroy}
          />
        )}
      </Section>
    </>
  );
}

export default function ChatInfoPanel({
  chat,
  onClose,
}: {
  chat: Chat;
  onClose: () => void;
}) {
  const group = chat.type === "GROUP";
  const Body = group ? GroupInfo : DirectInfo;
  return (
    <SidePanel title={group ? "Group info" : "Contact info"} onClose={onClose}>
      <Body chat={chat} onClose={onClose} />
    </SidePanel>
  );
}
