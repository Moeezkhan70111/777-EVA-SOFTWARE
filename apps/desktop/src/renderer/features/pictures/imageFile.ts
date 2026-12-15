import { PICTURE_THUMB_SIDE, cleanPictureName, isPictureType } from "@erp/domain";

// A picture chosen to upload: read once, measured, and given a thumbnail (a JPEG whose longest side is
// PICTURE_THUMB_SIDE), so the grid loads small files and only the viewer opens the full one.

export interface ChosenPicture {
  readonly dataUrl: string;
  readonly thumbDataUrl: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly width: number;
  readonly height: number;
  /** The file's own name without its extension: the name offered, which the person can change. */
  readonly suggestedName: string;
}

const readDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("unreadable")));
    reader.onerror = () => reject(new Error("unreadable"));
    reader.readAsDataURL(file);
  });

export const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("unreadable"));
    image.src = src;
  });

/** The thumbnail: the picture scaled down to fit PICTURE_THUMB_SIDE, on white (a PNG's transparency), as JPEG. */
export const thumbnailOf = (image: CanvasImageSource, width: number, height: number): string => {
  const scale = Math.min(1, PICTURE_THUMB_SIDE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("unreadable");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
};

/** Reads a chosen file as a picture, or throws when it is not one this page keeps. */
export const readChosenPicture = async (file: File): Promise<ChosenPicture> => {
  if (!isPictureType(file.type)) throw new Error("type");
  const dataUrl = await readDataUrl(file);
  const image = await loadImage(dataUrl);
  return {
    dataUrl, thumbDataUrl: thumbnailOf(image, image.naturalWidth, image.naturalHeight), mimeType: file.type, sizeBytes: file.size,
    width: image.naturalWidth, height: image.naturalHeight,
    suggestedName: cleanPictureName(file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ")).toUpperCase(),
  };
};

/** "2.4 MB", "640 KB". */
export const sizeText = (bytes: number): string =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
