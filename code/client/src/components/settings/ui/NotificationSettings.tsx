"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { useUpdateMe } from "@/src/hooks/useUpdateMe";
import {
  disablePush,
  enablePush,
  pushEnabled,
  pushSupported,
} from "@/src/lib/push";
import { useSession } from "../../providers/E2EProvider";
import ToggleSwitch from "../../ui/ToggleSwitch";

const ROWS = [
  ["notifyMessages", "Message notifications"],
  ["notifyGroups", "Group notifications"],
  ["notifyEmail", "Email me when I am offline"],
  ["notifySms", "Text me when I am offline"],
] as const;

export default function NotificationSettings() {
  const { me } = useSession();
  const update = useUpdateMe();
  const [push, setPush] = useState(false);
  const [phone, setPhone] = useState(me.phone ?? "");

  useEffect(() => {
    void pushEnabled()
      .then(setPush)
      .catch(() => undefined);
  }, []);

  const togglePush = async () => {
    try {
      await (push ? disablePush() : enablePush());
      setPush(!push);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-line p-4">
      <h2 className="font-semibold">Notifications</h2>
      <div className="flex items-center justify-between text-sm">
        <span>Browser push notifications</span>
        <ToggleSwitch
          checked={push}
          disabled={!pushSupported()}
          onChange={togglePush}
        />
      </div>
      {ROWS.map(([key, label]) => (
        <div key={key} className="flex items-center justify-between text-sm">
          <span>{label}</span>
          <ToggleSwitch
            checked={me[key]}
            onChange={() => update("notifications", { [key]: !me[key] })}
          />
        </div>
      ))}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void update("notifications", { phone }, "Phone number saved");
        }}
      >
        <input
          className="field"
          placeholder="Phone for texts, e.g. +14155550123"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <button className="btn">Save</button>
      </form>
    </section>
  );
}
