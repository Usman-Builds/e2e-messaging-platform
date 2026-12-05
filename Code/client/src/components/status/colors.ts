/** for text and lines drawn on a picture */
export const COLORS = [
  "#ffffff",
  "#000000",
  "#ff3b5c",
  "#ffb300",
  "#22c55e",
  "#38bdf8",
  "#a78bfa",
];

/** behind a status of words alone; the first is the default */
export const BACKGROUNDS = [
  "#005c4b",
  "#0b141a",
  "#1d4ed8",
  "#6d28d9",
  "#be123c",
  "#b45309",
];

/** The author chooses it, so only the colours on offer are ever used. */
export const background = (chosen?: string) =>
  chosen && BACKGROUNDS.includes(chosen) ? chosen : BACKGROUNDS[0];
