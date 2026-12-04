"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ChangeEvent, useState } from "react";
import {
  FaCamera,
  FaCheck,
  FaCopy,
  FaEnvelope,
  FaHashtag,
  FaPencilAlt,
} from "react-icons/fa";
import { errorMessage } from "@/src/endpoints/api";
import { useUpdateMe } from "@/src/hooks/useUpdateMe";
import { UserService } from "@/src/services/user.service";
import { uploadProfilePicture } from "@/src/utils/cloudinary";
import { notify } from "@/src/utils/toast";
import { useSession } from "../../providers/E2EProvider";
import Avatar from "../../ui/Avatar";
import IconButton from "../../ui/IconButton";

function copy(text: string) {
  void navigator.clipboard.writeText(text);
  notify.success("Copied");
}

function Editable({
  label,
  value,
  placeholder,
  required,
  onSave,
}: {
  label: string;
  value: string;
  placeholder?: string;
  required?: boolean;
  onSave: (value: string) => Promise<unknown>;
}) {
  const [draft, setDraft] = useState<string>();
  const editing = draft !== undefined;
  const blocked = required && editing && !draft.trim();
  const save = async () => {
    if (blocked || draft === undefined) return;
    await onSave(draft.trim());
    setDraft(undefined);
  };

  return (
    <div className="w-full">
      <p className="mb-2 text-sm text-accent">{label}</p>
      <div className="grid grid-cols-[1fr_auto] items-center gap-2">
        {editing ? (
          <input
            autoFocus
            className="field"
            value={draft}
            placeholder={placeholder}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save()}
          />
        ) : (
          <p className="truncate">{value || placeholder}</p>
        )}
        <IconButton
          icon={editing ? <FaCheck /> : <FaPencilAlt />}
          onClick={editing ? save : () => setDraft(value)}
        />
      </div>
    </div>
  );
}

export default function ProfileItem() {
  const { me } = useSession();
  const update = useUpdateMe();
  const client = useQueryClient();
  const [uploading, setUploading] = useState(false);

  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      return notify.error("Only images allowed");
    }
    if (file.size > 2 * 1024 * 1024) return notify.error("Max 2MB allowed");
    setUploading(true);
    try {
      const avatar = await uploadProfilePicture(file);
      await update("profile", { avatar }, "Profile photo updated");
    } catch (err) {
      notify.error(errorMessage(err, "Upload failed"));
    } finally {
      setUploading(false);
    }
  };

  const rename = async (username: string) => {
    try {
      client.setQueryData(["me"], await UserService.setUsername(username));
      notify.success("Username updated");
    } catch (err) {
      notify.error(errorMessage(err));
    }
  };

  return (
    <div className="w-full space-y-7 px-7 py-4">
      <div className="flex justify-center">
        <div className="relative h-[200px] w-[200px]">
          <Avatar name={me.name} src={me.avatar} size="xl" />
          <label className="absolute bottom-2 right-2 cursor-pointer rounded-full bg-accent p-3.5 text-white shadow">
            <input type="file" accept="image/*" hidden onChange={upload} />
            <FaCamera size={18} />
          </label>
          {uploading && (
            <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/60 text-xs text-white">
              Uploading...
            </div>
          )}
        </div>
      </div>

      <Editable
        label="Name"
        value={me.name}
        required
        onSave={(name) => update("profile", { name }, "Name updated")}
      />
      <Editable
        label="About"
        value={me.bio ?? ""}
        placeholder="Write something about yourself"
        onSave={(bio) => update("profile", { bio }, "Status updated")}
      />
      <Editable
        label="Username"
        value={me.username ?? ""}
        required
        onSave={rename}
      />

      <div className="grid grid-cols-[1fr_auto] items-center gap-2 text-sm">
        <div className="flex items-center gap-2 truncate">
          <FaEnvelope />
          <span className="truncate">{me.email}</span>
        </div>
        <IconButton icon={<FaCopy />} onClick={() => copy(me.email)} />
      </div>
      <div className="grid grid-cols-[1fr_auto] items-center gap-2 text-sm">
        <div className="flex items-center gap-2 truncate">
          <FaHashtag />
          <span className="truncate">@{me.username}</span>
        </div>
        <IconButton icon={<FaCopy />} onClick={() => copy(`@${me.username}`)} />
      </div>
    </div>
  );
}
