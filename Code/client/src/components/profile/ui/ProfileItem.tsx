"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ReactNode, useState } from "react";
import { FaCopy, FaEnvelope, FaHashtag } from "react-icons/fa";
import { errorMessage } from "@/src/endpoints/api";
import { useUpdateMe } from "@/src/hooks/useUpdateMe";
import { UserService } from "@/src/services/user.service";
import { uploadProfilePicture } from "@/src/utils/cloudinary";
import { notify } from "@/src/utils/toast";
import { useSession } from "../../providers/E2EProvider";
import Editable from "../../ui/Editable";
import PicturePicker from "../../ui/PicturePicker";

function copy(text: string) {
  void navigator.clipboard.writeText(text);
  notify.success("Copied");
}

function Copyable({
  label,
  icon,
  value,
}: {
  label: string;
  icon: ReactNode;
  value: string;
}) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-2">
      <div className="flex min-w-0 items-center gap-3">
        <span className="text-muted" aria-hidden>
          {icon}
        </span>
        <span className="truncate">{value}</span>
      </div>
      <button
        type="button"
        className="icon-btn"
        title="Copy"
        aria-label={`Copy ${label}`}
        onClick={() => copy(value)}
      >
        <FaCopy />
      </button>
    </div>
  );
}

export default function ProfileItem() {
  const { me } = useSession();
  const update = useUpdateMe();
  const client = useQueryClient();
  const [uploading, setUploading] = useState(false);

  const upload = async (file: File) => {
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
        <PicturePicker
          name={me.name}
          src={me.avatar}
          busy={uploading}
          onPick={upload}
        />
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

      <div className="flex flex-col gap-1">
        <Copyable label="email" icon={<FaEnvelope />} value={me.email} />
        <Copyable
          label="username"
          icon={<FaHashtag />}
          value={`@${me.username}`}
        />
      </div>
    </div>
  );
}
