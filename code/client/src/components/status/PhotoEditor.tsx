"use client";

import { PointerEvent, useEffect, useRef, useState } from "react";
import { LuPencil, LuRotateCw, LuTrash2, LuType, LuUndo2 } from "react-icons/lu";
import {
  type Edits,
  type Label,
  labelAt,
  paint,
  type Point,
  rotate,
} from "@/src/lib/photo";
import { COLORS } from "./colors";

const tool = (active?: boolean) =>
  `flex h-11 min-w-11 items-center justify-center gap-2 rounded-full px-3 text-sm disabled:opacity-35 ${active ? "bg-white text-black" : "bg-white/10 hover:bg-white/20"}`;

/** Text, drawing and turning, over a picture shown whole between black bars. */
export default function PhotoEditor({
  image,
  edits,
  onChange,
}: {
  image: HTMLImageElement;
  edits: Edits;
  onChange: (edits: Edits) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [drawing, setDrawing] = useState(false);
  const [color, setColor] = useState(COLORS[0]);
  const [selected, setSelected] = useState<number>();
  /** what each step replaced, for undoing */
  const [history, setHistory] = useState<Edits[]>([]);
  const gesture = useRef<{
    id?: number;
    dx: number;
    dy: number;
    moved?: boolean;
  }>(undefined);
  const nextId = useRef(1);
  const label = edits.labels.find((l) => l.id === selected);

  useEffect(() => {
    paint(canvas.current!, image, edits, selected);
  }, [image, edits, selected]);

  const remember = () => setHistory((h) => [...h.slice(-49), edits]);
  const change = (next: Edits) => {
    remember();
    onChange(next);
  };
  const update = (patch: Partial<Label>) =>
    onChange({
      ...edits,
      labels: edits.labels.map((l) =>
        l.id === selected ? { ...l, ...patch } : l,
      ),
    });

  /** Leaves the text being worked on; one left blank is dropped. */
  const settle = () => {
    setSelected(undefined);
    return { ...edits, labels: edits.labels.filter((l) => l.text.trim()) };
  };

  const addText = () => {
    const kept = settle();
    const { width, height } = canvas.current!;
    const id = nextId.current++;
    remember();
    onChange({
      ...kept,
      labels: [
        ...kept.labels,
        {
          id,
          x: width / 2,
          y: height / 2,
          text: "",
          color,
          size: 0.08,
          boxed: false,
        },
      ],
    });
    setSelected(id);
    setDrawing(false);
    requestAnimationFrame(() => field.current?.focus());
  };

  /** Where a touch falls on the picture, allowing for the bars around it. */
  const locate = (e: PointerEvent): Point => {
    const element = canvas.current!;
    const box = element.getBoundingClientRect();
    const scale = Math.min(
      box.width / element.width,
      box.height / element.height,
    );
    return {
      x: (e.clientX - box.left - (box.width - element.width * scale) / 2) / scale,
      y: (e.clientY - box.top - (box.height - element.height * scale) / 2) / scale,
    };
  };

  const down = (e: PointerEvent) => {
    const at = locate(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (drawing) {
      const { width, height } = canvas.current!;
      gesture.current = { dx: 0, dy: 0 };
      change({
        ...edits,
        strokes: [
          ...edits.strokes,
          { color, width: Math.min(width, height) / 90, points: [at] },
        ],
      });
      return;
    }
    const hit = labelAt(canvas.current!, edits.labels, at);
    if (!hit) return onChange(settle());
    setSelected(hit.id);
    gesture.current = { id: hit.id, dx: hit.x - at.x, dy: hit.y - at.y };
  };

  const move = (e: PointerEvent) => {
    const current = gesture.current;
    if (!current) return;
    const at = locate(e);
    const { width, height } = canvas.current!;
    if (current.id === undefined) {
      const strokes = [...edits.strokes];
      const last = strokes.pop();
      if (!last) return;
      strokes.push({ ...last, points: [...last.points, at] });
      return onChange({ ...edits, strokes });
    }
    // only a drag is a step to undo, not the touch that picks a text out
    if (!current.moved) remember();
    current.moved = true;
    const within = (value: number, most: number) =>
      Math.max(0, Math.min(most, value));
    onChange({
      ...edits,
      labels: edits.labels.map((l) =>
        l.id === current.id
          ? {
              ...l,
              x: within(at.x + current.dx, width),
              y: within(at.y + current.dy, height),
            }
          : l,
      ),
    });
  };

  const undo = () => {
    const previous = history.at(-1);
    if (!previous) return;
    setHistory(history.slice(0, -1));
    setSelected(undefined);
    onChange(previous);
  };

  const pick = (next: string) => {
    setColor(next);
    if (label) update({ color: next });
  };

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button type="button" className={tool()} onClick={addText}>
          <LuType size={18} aria-hidden /> Text
        </button>
        <button
          type="button"
          className={tool(drawing)}
          aria-pressed={drawing}
          onClick={() => {
            onChange(settle());
            setDrawing(!drawing);
          }}
        >
          <LuPencil size={18} aria-hidden /> Draw
        </button>
        <button
          type="button"
          className={tool()}
          aria-label="Rotate"
          title="Rotate"
          onClick={() => change(rotate(image, settle()))}
        >
          <LuRotateCw size={18} />
        </button>
        <button
          type="button"
          className={tool()}
          aria-label="Undo"
          title="Undo"
          disabled={!history.length}
          onClick={undo}
        >
          <LuUndo2 size={18} />
        </button>
      </div>

      <div className="relative min-h-0 flex-1 bg-black">
        <canvas
          ref={canvas}
          role="img"
          aria-label="Your picture"
          className={`absolute inset-0 h-full w-full touch-none object-contain ${drawing ? "cursor-crosshair" : label ? "cursor-move" : ""}`}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={() => (gesture.current = undefined)}
          onPointerCancel={() => (gesture.current = undefined)}
        />
      </div>

      {(drawing || label) && (
        <div className="flex flex-col gap-2">
          <div
            role="group"
            aria-label="Colour"
            className="flex flex-wrap items-center justify-center gap-2"
          >
            {COLORS.map((option) => (
              <button
                key={option}
                type="button"
                aria-label={`Colour ${option}`}
                aria-pressed={(label?.color ?? color) === option}
                className="h-8 w-8 rounded-full border-2 border-white/40 aria-pressed:scale-110 aria-pressed:border-white short:h-7 short:w-7"
                style={{ background: option }}
                onClick={() => pick(option)}
              />
            ))}
          </div>
          {label && (
            <div className="mx-auto flex w-full max-w-xl items-center gap-2">
              <textarea
                ref={field}
                rows={1}
                aria-label="Text on the picture"
                placeholder="Type, then drag it into place"
                maxLength={200}
                className="max-h-20 min-w-0 flex-1 resize-none rounded-lg bg-white/10 px-3 py-2 text-sm outline-none [field-sizing:content] focus:ring-2 focus:ring-accent"
                value={label.text}
                onChange={(e) => update({ text: e.target.value })}
              />
              <input
                type="range"
                aria-label="Text size"
                className="w-20 accent-white sm:w-28"
                min={0.04}
                max={0.2}
                step={0.005}
                value={label.size}
                onChange={(e) => update({ size: Number(e.target.value) })}
              />
              <button
                type="button"
                className={tool(label.boxed)}
                aria-pressed={label.boxed}
                onClick={() => update({ boxed: !label.boxed })}
              >
                Box
              </button>
              <button
                type="button"
                className={tool()}
                aria-label="Remove this text"
                title="Remove this text"
                onClick={() => {
                  setSelected(undefined);
                  change({
                    ...edits,
                    labels: edits.labels.filter((l) => l.id !== label.id),
                  });
                }}
              >
                <LuTrash2 size={18} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
