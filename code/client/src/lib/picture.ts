import { AVATAR_LIMIT } from "./messaging/details";

/** Crops and shrinks a picture until it is small enough to travel in a message. */
export async function smallPicture(file: File) {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  for (const [size, quality] of [
    [256, 0.85],
    [192, 0.8],
    [128, 0.7],
    [96, 0.6],
  ]) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    canvas
      .getContext("2d")!
      .drawImage(
        image,
        (image.width - side) / 2,
        (image.height - side) / 2,
        side,
        side,
        0,
        0,
        size,
        size,
      );
    const data = canvas.toDataURL("image/jpeg", quality);
    if (data.length <= AVATAR_LIMIT) return data;
  }
  throw new Error("That picture could not be made small enough");
}
