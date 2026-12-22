const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const SIDE = 640; // pixels sent; the server makes it smaller still
const BEHIND_TRANSPARENT = "#282623";

/** The square part of a photo to keep. `x` and `y` are its middle, from 0 to 1. */
export function cropBox({ width, height, zoom = 1, x = 0.5, y = 0.5 }) {
  const side = Math.min(width, height) / zoom;
  const place = (middle, length) => Math.min(Math.max(middle * length - side / 2, 0), length - side);
  return { side, left: place(x, width), top: place(y, height) };
}

/** Moves the photo under the frame by a part of the frame's width, and stops at the photo's edges. */
export function moveCrop(crop, right, down) {
  const { side, left, top } = cropBox(crop);
  const middle = (start, length) => Math.min(Math.max(start, 0), length - side) + side / 2;
  return {
    ...crop,
    x: middle(left - right * side, crop.width) / crop.width,
    y: middle(top - down * side, crop.height) / crop.height,
  };
}

/** Decodes a photo on this device, turned the right way up. */
export async function readPhoto(file) {
  if (!PHOTO_TYPES.includes(file.type)) throw new Error("Choose a JPEG, PNG or WebP photo.");
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error("This file can't be opened as a photo. Try another one.");
  }
}

export function drawCrop(canvas, photo, crop) {
  const { side, left, top } = cropBox(crop);
  canvas.width = SIDE;
  canvas.height = SIDE;
  const context = canvas.getContext("2d");
  context.fillStyle = BEHIND_TRANSPARENT;
  context.fillRect(0, 0, SIDE, SIDE);
  context.imageSmoothingQuality = "high";
  context.drawImage(photo, left, top, side, side, 0, 0, SIDE, SIDE);
}

export const canvasToPhoto = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
