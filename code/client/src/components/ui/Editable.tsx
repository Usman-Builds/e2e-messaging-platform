"use client";

import { useState } from "react";
import { FaCheck, FaPencilAlt } from "react-icons/fa";

/** A value shown with a pencil, which turns into a field to change it. */
export default function Editable({
  label,
  value,
  placeholder,
  required,
  maxLength,
  onSave,
}: {
  label: string;
  value: string;
  placeholder?: string;
  required?: boolean;
  maxLength?: number;
  onSave: (value: string) => Promise<unknown>;
}) {
  const [draft, setDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  const editing = draft !== undefined;
  const blocked = saving || (required && editing && !draft.trim());
  const save = async () => {
    if (blocked || draft === undefined) return;
    setSaving(true);
    try {
      await onSave(draft.trim());
      setDraft(undefined);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full">
      <p className="mb-1 text-sm text-accent">{label}</p>
      <div className="grid min-h-10 grid-cols-[1fr_auto] items-center gap-2">
        {editing ? (
          <input
            autoFocus
            className="field"
            aria-label={label}
            value={draft}
            placeholder={placeholder}
            maxLength={maxLength}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void save();
              if (e.key === "Escape") setDraft(undefined);
            }}
          />
        ) : (
          <p className={`break-words ${value ? "" : "text-muted"}`}>
            {value || placeholder}
          </p>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label={`${editing ? "Save" : "Edit"} ${label.toLowerCase()}`}
          title={editing ? "Save" : "Edit"}
          disabled={blocked}
          onClick={editing ? save : () => setDraft(value)}
        >
          {editing ? <FaCheck /> : <FaPencilAlt />}
        </button>
      </div>
    </div>
  );
}
