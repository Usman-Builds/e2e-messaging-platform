"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { useRoster } from "@/src/hooks/useChats";
import { memberName } from "@/src/lib/format";
import type { Chat } from "@/src/types/api";
import { useSession } from "../../providers/E2EProvider";

const box =
  "mx-auto my-2 flex w-fit max-w-lg flex-col items-center gap-1 rounded-lg bg-notice px-3 py-2 text-center text-xs text-notice-fg shadow-sm";

/**
 * What the user needs to know, or decide, about who can read this chat: changed
 * security keys, members who are not in the encrypted conversation, and whether
 * this device is still waiting to be let in.
 */
export default function ChatSecurity({ chat }: { chat: Chat }) {
  const { me, messenger } = useSession();
  const ids = chat.participants.map((p) => p.user.id);
  const security = useRoster(chat.id, ids);
  const [busy, setBusy] = useState(false);
  if (!security.data) return null;
  const { roster, warnings } = security.data;

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const outside =
    chat.type === "GROUP" && roster && !roster.waiting
      ? chat.participants
          .map((p) => p.user)
          .filter((user) => !roster.users.includes(user.id))
      : [];

  return (
    <>
      {roster?.waiting && (
        <p className={box}>
          This device is waiting to be added back to the conversation. It
          happens when another member, or another of your devices, is online.
        </p>
      )}
      {warnings.map((pin) => {
        const name = memberName(chat, pin.userId, me.id);
        return (
          <div key={pin.userId} className={box} role="alert">
            <p>
              {pin.refused
                ? `${name}'s security key changed. You had verified them, so nothing new is shared with the new key until you approve it.`
                : `${name}'s security key changed. This happens when they reset their encryption; compare safety numbers if you did not expect it.`}
            </p>
            <button
              className="font-semibold underline touch:py-2"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await messenger.trust.accept(pin.userId);
                  await messenger.reconcile(chat.id);
                })
              }
            >
              {pin.refused ? "Approve the new key" : "OK"}
            </button>
          </div>
        );
      })}
      {outside.map((user) => (
        <div key={user.id} className={box}>
          <p>
            {user.name} is listed in this group but cannot read it.
            {!user.identityKey && " They have not set up encryption yet."}
          </p>
          {user.identityKey && (
            <button
              className="font-semibold underline touch:py-2"
              disabled={busy}
              onClick={() =>
                run(() => messenger.establish(chat.id, [user.id]))
              }
            >
              Add them to the encrypted conversation
            </button>
          )}
        </div>
      ))}
    </>
  );
}
