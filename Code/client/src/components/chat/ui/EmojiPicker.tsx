"use client";

import { useEffect, useRef, useState } from "react";
import { FaRegSmile } from "react-icons/fa";

const EMOJI = (
  "😀 😃 😄 😁 😆 😅 😂 🤣 🥲 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😗 😋 😛 😜 🤪 😝 " +
  "🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😴 😷 🤒 🤕 🤢 🥵 🥶 😵 🤯 🥳 " +
  "😎 🤓 🧐 😕 😟 🙁 😮 😲 😳 🥺 😧 😨 😰 😥 😢 😭 😱 😖 😞 😓 😩 😫 🥱 😤 " +
  "😡 😠 🤬 👍 👎 👌 ✌️ 🤞 🤟 👈 👉 👆 👇 ✋ 👋 👏 🙌 🤝 🙏 💪 👀 ❤️ 🧡 💛 " +
  "💚 💙 💜 🖤 💔 💕 💯 🔥 ✨ 🎉 🎂 🎁 ⚽ 🏀 🍕 🍔 🍟 ☕ 🌹 🌞 🌙 ⭐ 🚗 ✈️"
).split(" ");

export default function EmojiPicker({
  onPick,
}: {
  onPick: (emoji: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const outside = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, []);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className={`icon-btn ${open ? "!text-accent" : ""}`}
        title="Emoji"
        aria-label="Emoji"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <FaRegSmile size={22} />
      </button>
      {open && (
        <div className="absolute bottom-full left-0 z-40 mb-2 grid max-h-64 w-[19rem] grid-cols-8 gap-1 overflow-y-auto rounded-xl bg-panel p-2 shadow-[0_2px_16px_rgba(0,0,0,0.35)] dark:bg-header">
          {EMOJI.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="rounded text-xl hover:bg-active"
              onClick={() => onPick(emoji)}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
