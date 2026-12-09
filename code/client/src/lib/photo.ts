/**
 * Drawing on a picture before it is posted: quarter turns, lines and text. It
 * is all painted onto one canvas, so what is on screen is what is sent, and the
 * edits become part of the picture before it is encrypted.
 */

/** the longest side of a picture after editing */
const LARGEST = 2048;

export interface Point {
  x: number;
  y: number;
}

export interface Stroke {
  color: string;
  width: number;
  points: Point[];
}

export interface Label {
  id: number;
  /** the middle of the text */
  x: number;
  y: number;
  text: string;
  color: string;
  /** of the font, as a share of the picture's shorter side */
  size: number;
  /** on a dark patch, for busy pictures */
  boxed: boolean;
}

export interface Edits {
  /** quarter turns clockwise */
  turns: number;
  strokes: Stroke[];
  labels: Label[];
}

export const untouched: Edits = { turns: 0, strokes: [], labels: [] };

export const isEdited = (edits: Edits) =>
  edits.turns % 4 !== 0 ||
  edits.strokes.length > 0 ||
  edits.labels.some((l) => l.text.trim());

/** The size of the edited picture, in the units positions are given in. */
export function frame(image: HTMLImageElement, turns: number) {
  const scale = Math.min(
    1,
    LARGEST / Math.max(image.naturalWidth, image.naturalHeight),
  );
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  return turns % 2 ? { width: height, height: width } : { width, height };
}

/** A further quarter turn, taking what was added along with the picture. */
export function rotate(image: HTMLImageElement, edits: Edits): Edits {
  const { height } = frame(image, edits.turns);
  const move = <T extends Point>(p: T): T => ({ ...p, x: height - p.y, y: p.x });
  return {
    turns: (edits.turns + 1) % 4,
    strokes: edits.strokes.map((s) => ({ ...s, points: s.points.map(move) })),
    labels: edits.labels.map(move),
  };
}

function layout(
  context: CanvasRenderingContext2D,
  label: Label,
  width: number,
  height: number,
) {
  const size = label.size * Math.min(width, height);
  context.font = `600 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  const limit = width * 0.9;
  const lines: string[] = [];
  for (const paragraph of label.text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      const longer = line ? `${line} ${word}` : word;
      if (context.measureText(longer).width <= limit) {
        line = longer;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      // a word wider than the picture is broken where it has to be
      for (const letter of word) {
        if (line && context.measureText(line + letter).width > limit) {
          lines.push(line);
          line = "";
        }
        line += letter;
      }
    }
    lines.push(line);
  }
  const wide = Math.max(size, ...lines.map((l) => context.measureText(l).width));
  return {
    size,
    lines,
    width: wide + size * 0.8,
    height: lines.length * size * 1.25 + size * 0.4,
  };
}

/** The topmost piece of text at a point. */
export function labelAt(
  canvas: HTMLCanvasElement,
  labels: Label[],
  point: Point,
) {
  const context = canvas.getContext("2d")!;
  return [...labels].reverse().find((label) => {
    const box = layout(context, label, canvas.width, canvas.height);
    return (
      Math.abs(point.x - label.x) <= box.width / 2 &&
      Math.abs(point.y - label.y) <= box.height / 2
    );
  });
}

export function paint(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  edits: Edits,
  /** outlined, while being worked on */
  selected?: number,
) {
  const { width, height } = frame(image, edits.turns);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const context = canvas.getContext("2d")!;
  context.save();
  context.fillStyle = "#000";
  context.fillRect(0, 0, width, height);
  context.translate(width / 2, height / 2);
  context.rotate((edits.turns * Math.PI) / 2);
  const flat = frame(image, 0);
  context.drawImage(
    image,
    -flat.width / 2,
    -flat.height / 2,
    flat.width,
    flat.height,
  );
  context.restore();

  context.lineCap = context.lineJoin = "round";
  for (const stroke of edits.strokes) {
    context.strokeStyle = stroke.color;
    context.lineWidth = stroke.width;
    context.beginPath();
    stroke.points.forEach((p, i) =>
      i ? context.lineTo(p.x, p.y) : context.moveTo(p.x, p.y),
    );
    // a single touch still leaves a dot
    if (stroke.points.length === 1) {
      context.lineTo(stroke.points[0].x + 0.1, stroke.points[0].y);
    }
    context.stroke();
  }

  for (const label of edits.labels) {
    const box = layout(context, label, width, height);
    const top = label.y - box.height / 2;
    context.save();
    if (label.boxed && label.text.trim()) {
      context.fillStyle = "rgba(0,0,0,0.6)";
      context.beginPath();
      context.roundRect(
        label.x - box.width / 2,
        top,
        box.width,
        box.height,
        box.size * 0.35,
      );
      context.fill();
    } else {
      context.shadowColor = "rgba(0,0,0,0.65)";
      context.shadowBlur = box.size * 0.18;
    }
    context.fillStyle = label.color;
    context.textAlign = "center";
    context.textBaseline = "middle";
    box.lines.forEach((line, i) =>
      context.fillText(
        line,
        label.x,
        top + box.size * 0.2 + (i + 0.5) * box.size * 1.25,
      ),
    );
    context.restore();
    if (label.id === selected) {
      context.save();
      context.strokeStyle = "#fff";
      context.lineWidth = Math.max(2, width / 400);
      context.setLineDash([width / 80, width / 120]);
      context.strokeRect(label.x - box.width / 2, top, box.width, box.height);
      context.restore();
    }
  }
}

/** The edited picture as a JPEG no larger than `limit` bytes. */
export async function render(
  image: HTMLImageElement,
  edits: Edits,
  limit: number,
) {
  const canvas = document.createElement("canvas");
  paint(canvas, image, {
    ...edits,
    labels: edits.labels.filter((l) => l.text.trim()),
  });
  for (const quality of [0.9, 0.8, 0.65, 0.5]) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
    if (blob && blob.size <= limit) return blob;
  }
  throw new Error("That picture could not be made small enough");
}

/** Decodes a chosen file, upright whatever its orientation tag says. */
export function loadImage(file: Blob) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("This browser cannot open that picture"));
    };
    image.src = url;
  });
}
