"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FormEvent, useState } from "react";
import { FaDesktop } from "react-icons/fa";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { time } from "@/src/lib/format";
import { approveLink } from "@/src/lib/messaging/link";
import type { DeviceInfo } from "@/src/lib/messaging/http";
import { historyTransfer } from "@/src/lib/media";
import { server, useSession } from "../../providers/E2EProvider";
import Modal from "../../ui/Modal";
import QrScanner from "../../ui/QrScanner";
import { ask } from "../../ui/Confirm";

function LinkModal({ onClose }: { onClose: () => void }) {
  const { me, messenger } = useSession();
  const client = useQueryClient();
  const [code, setCode] = useState("");
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);

  const approve = async (value: string) => {
    setBusy(true);
    try {
      const files = historyTransfer(me.id);
      await approveLink(
        server,
        me.id,
        messenger.device.account,
        value,
        async () => {
          const uploads = [];
          for (const part of await messenger.exportHistory(files.limit)) {
            uploads.push(await files.store(new TextEncoder().encode(part)));
          }
          return uploads;
        },
      );
      toast.success("Approved. The new device is copying your messages.");
      await client.invalidateQueries({ queryKey: ["devices"] });
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void approve(code);
  };

  return (
    <Modal title="Link a device" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <p className="text-sm text-muted">
          Enter the code shown by your new device. It receives your account key
          and the messages on this device, so only approve a device you are
          setting up yourself. Never enter a code someone sent you.
        </p>
        {scanning ? (
          <QrScanner
            onRead={(text) => {
              setScanning(false);
              setCode(text.replace(/^PRIVYLINK:/, ""));
            }}
          />
        ) : (
          <button
            type="button"
            className="btn-ghost self-start"
            onClick={() => setScanning(true)}
          >
            Scan with camera
          </button>
        )}
        <input
          className="field font-mono"
          placeholder="Code from the new device"
          autoComplete="off"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <button className="btn self-end" disabled={busy || !code.trim()}>
          {busy ? "Linking..." : "Link this device"}
        </button>
      </form>
    </Modal>
  );
}

export default function LinkedDevices() {
  const client = useQueryClient();
  const devices = useQuery({ queryKey: ["devices"], queryFn: server.devices });
  const [linking, setLinking] = useState(false);

  const remove = async (device: DeviceInfo) => {
    const sure = await ask({
      title: `Remove ${device.name}?`,
      message:
        "It is signed out and removed from your chats.\n\nIf it was lost or stolen, also change your password and reset your encryption: it held your account key.",
      action: "Remove",
      danger: true,
    });
    if (!sure) return;
    try {
      await server.removeDevice(device.id);
      await client.invalidateQueries({ queryKey: ["devices"] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <section className="flex flex-col gap-3">
      <button className="btn self-start" onClick={() => setLinking(true)}>
        Link a device
      </button>
      {devices.isError && (
        <p className="text-sm text-red-500">Could not load your devices.</p>
      )}
      {devices.data?.map((device) => (
        <div
          key={device.id}
          className="flex items-center gap-3 rounded-lg border border-line p-3"
        >
          <FaDesktop className="shrink-0 text-muted" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm">{device.name}</p>
            <p className="text-xs text-muted">
              {device.current ? "This device · " : ""}
              added {time(device.createdAt)}
            </p>
          </div>
          {!device.current && (
            <button
              className="btn-ghost !px-4 !py-1.5 !text-red-500"
              onClick={() => remove(device)}
            >
              Remove
            </button>
          )}
        </div>
      ))}
      <p className="text-xs text-muted">
        You are told when a device is added. If you see one you do not
        recognise, remove it, change your password and reset your encryption.
      </p>
      {linking && <LinkModal onClose={() => setLinking(false)} />}
    </section>
  );
}
