"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { useContacts } from "@/src/hooks/useChats";
import { base64 } from "@/src/lib/mls/encoding";
import { chatAvatar, chatName, peerOf, presence } from "@/src/lib/format";
import { uploadToCloudinary } from "@/src/utils/cloudinary";
import { ChatsService } from "@/src/services/chats.service";
import { ContactsService } from "@/src/services/contacts.service";
import type { Chat } from "@/src/types/api";
import { useSession } from "../providers/E2EProvider";
import Avatar from "../ui/Avatar";
import { SidePanel } from "../ui/Panel";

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

function DirectInfo({ chat, onClose }: { chat: Chat; onClose: () => void }) {
  const { me, messenger } = useSession();
  const act = useAction();
  const router = useRouter();
  const peer = peerOf(chat, me.id);
  const contact = useContacts().data?.find((c) => c.id === peer?.id);
  const number = useQuery({
    queryKey: ["safety", peer?.id, peer?.identityKey],
    queryFn: async () => {
      if (peer!.identityKey) {
        await messenger.trust.see(peer!.id, peer!.identityKey);
      }
      const mine = base64(messenger.device.account.publicKey);
      return (await messenger.trust.safetyNumber(mine, peer!.id)) ?? null;
    },
    enabled: !!peer,
    networkMode: "always",
  });
  if (!peer) return <p className="text-muted">This account was deleted.</p>;
  const leave = () => {
    onClose();
    router.push("/chats");
  };

  return (
    <>
      <p className="text-sm text-muted">@{peer.username}</p>
      <p className="text-sm">{peer.status}</p>
      <p className="text-xs text-muted">{presence(peer)}</p>
      <div className="rounded-lg border border-line p-3">
        <p className="text-xs text-muted">
          Safety number. Compare it with {peer.name} in person; if it matches,
          your chat is not being intercepted.
        </p>
        <p className="mt-2 font-mono text-sm">
          {number.data ?? "Your contact has not set up encryption yet"}
        </p>
      </div>
      {contact && (
        <div className="flex gap-2">
          <button
            className="btn-ghost flex-1"
            onClick={() =>
              act(() =>
                ContactsService.setPreference(peer.id, {
                  favorite: !contact.favorite,
                }),
              )
            }
          >
            {contact.favorite ? "Remove favorite" : "Add to favorites"}
          </button>
          <button
            className="btn-ghost flex-1"
            onClick={() =>
              confirm(`Remove ${peer.name} from your contacts?`) &&
              act(() => ContactsService.remove(peer.id), leave)
            }
          >
            Remove contact
          </button>
        </div>
      )}
      <button
        className="btn-danger"
        onClick={() =>
          confirm(`Block ${peer.name}?`) &&
          act(() => ContactsService.block(peer.id), leave)
        }
      >
        Block
      </button>
    </>
  );
}

function GroupInfo({ chat, onClose }: { chat: Chat; onClose: () => void }) {
  const { me, messenger } = useSession();
  const act = useAction();
  const router = useRouter();
  const contacts = useContacts();
  const [name, setName] = useState(chat.name ?? "");
  const [description, setDescription] = useState(chat.description ?? "");
  const role = chat.me.role;
  const admin = role !== "MEMBER";
  const members = new Set(chat.participants.map((p) => p.user.id));
  const addable = contacts.data?.filter((c) => !members.has(c.id)) ?? [];
  const leave = () => {
    onClose();
    router.push("/chats");
  };

  const changePicture = async (file?: File) => {
    if (!file) return;
    await act(async () => {
      const avatar = await uploadToCloudinary(file);
      await ChatsService.updateGroup(chat.id, { avatar });
    });
  };

  return (
    <>
      {admin ? (
        <>
          <input
            className="field"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
          />
          <input
            className="field"
            placeholder="Description"
            value={description}
            maxLength={500}
            onChange={(e) => setDescription(e.target.value)}
          />
          <div className="flex gap-2">
            <button
              className="btn flex-1"
              disabled={!name.trim()}
              onClick={() =>
                act(
                  () =>
                    ChatsService.updateGroup(chat.id, {
                      name: name.trim(),
                      description,
                    }),
                  () => toast.success("Saved"),
                )
              }
            >
              Save
            </button>
            <label className="btn-ghost cursor-pointer">
              Change picture
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => changePicture(e.target.files?.[0])}
              />
            </label>
          </div>
        </>
      ) : (
        <p className="text-sm">{chat.description}</p>
      )}

      <p className="text-xs text-muted">{chat.participants.length} members</p>
      {chat.participants.map(({ user, role: theirs }) => {
        const self = user.id === me.id;
        const removable =
          !self &&
          admin &&
          theirs !== "OWNER" &&
          !(theirs === "ADMIN" && role !== "OWNER");
        return (
          <div key={user.id} className="flex items-center gap-2">
            <Avatar name={user.name} src={user.avatar} size="sm" />
            <span className="min-w-0 flex-1 truncate text-sm">
              {self ? "You" : user.name}
              {theirs !== "MEMBER" && (
                <span className="ml-2 text-xs text-accent">
                  {theirs.toLowerCase()}
                </span>
              )}
            </span>
            {!self && theirs === "MEMBER" && admin && (
              <button
                className="text-xs underline"
                onClick={() =>
                  act(() => ChatsService.setAdmin(chat.id, user.id, true))
                }
              >
                Make admin
              </button>
            )}
            {!self && theirs === "ADMIN" && role === "OWNER" && (
              <button
                className="text-xs underline"
                onClick={() =>
                  act(() => ChatsService.setAdmin(chat.id, user.id, false))
                }
              >
                Dismiss admin
              </button>
            )}
            {removable && (
              <button
                className="text-xs text-red-500 underline"
                onClick={() =>
                  act(async () => {
                    await ChatsService.removeMember(chat.id, user.id);
                    // new keys that the removed member never sees
                    await messenger.reconcile(chat.id);
                  })
                }
              >
                Remove
              </button>
            )}
          </div>
        );
      })}

      {admin && addable.length > 0 && (
        <select
          className="field"
          value=""
          onChange={(e) => {
            const userId = Number(e.target.value);
            void act(async () => {
              await ChatsService.addMember(chat.id, userId);
              await messenger.establish(chat.id, [userId]);
            });
          }}
        >
          <option value="" disabled>
            Add a member...
          </option>
          {addable.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      )}

      <button
        className="btn-ghost"
        onClick={() =>
          confirm("Leave this group? Its messages are removed from this device.") &&
          act(async () => {
            await ChatsService.removeMember(chat.id, me.id);
            await messenger.forget(chat.id);
          }, leave)
        }
      >
        Leave group
      </button>
      {role === "OWNER" && (
        <button
          className="btn-danger"
          onClick={() =>
            confirm("Delete this group for everyone?") &&
            act(async () => {
              await ChatsService.deleteGroup(chat.id);
              await messenger.forget(chat.id);
            }, leave)
          }
        >
          Delete group
        </button>
      )}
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
  const { me } = useSession();
  const name = chatName(chat, me.id);
  const Body = chat.type === "GROUP" ? GroupInfo : DirectInfo;
  return (
    <SidePanel
      title={chat.type === "GROUP" ? "Group info" : "Contact info"}
      onClose={onClose}
    >
      <div className="flex flex-col items-center gap-3 border-b-8 border-bg pb-4">
        <Avatar
          size="xl"
          name={name}
          src={chatAvatar(chat, me.id)}
          group={chat.type === "GROUP"}
        />
        <h3 className="text-center text-2xl font-light">{name}</h3>
      </div>
      <Body chat={chat} onClose={onClose} />
    </SidePanel>
  );
}
