/**
 * Picture files from the computer (dropped on the canvas, Import to Stage, a background, a picture inside a pose): which ones
 * CB Studio takes and how big they may be. The server checks the same limit (app/api/assets/upload and backend/projects/views.py).
 */
const MB = 1024 * 1024;
/** Bigger than this is refused. */
export const MAX_PICTURE_BYTES = 200 * MB;
/** Bigger than this asks first (LargePictureDialog). */
export const LARGE_PICTURE_BYTES = 50 * MB;

// What the editor and the MP4 export (Chromium) can both draw; a Mac browser can also show HEIC and TIFF, the export can't.
const TYPES: Record<string, string> = {
  png: "image/png", apng: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
  gif: "image/gif", svg: "image/svg+xml", avif: "image/avif", bmp: "image/bmp",
};
const KNOWN = new Set([...Object.values(TYPES), "image/apng"]);

/** The file as a picture (with its type filled in when the system gave none), or null when CB Studio can't draw it. */
const asPicture = (file: File): File | null => {
  if (KNOWN.has(file.type)) return file;
  const type = file.type ? undefined : TYPES[file.name.split(".").pop()?.toLowerCase() || ""];
  return type ? new File([file], file.name, { type, lastModified: file.lastModified }) : null;
};

/** "86 MB", "50.1 MB": rounded up, so a file just over a limit never reads as the limit itself. */
export const megabytes = (bytes: number) => `${Math.ceil((bytes / MB) * 10) / 10} MB`;

export type SortedPictures = { pictures: File[]; large: File[]; tooLarge: File[]; wrong: File[] };

/** `pictures` are the ones that can come in, in their order, the `large` ones among them. */
export function sortPictures(files: Iterable<File>): SortedPictures {
  const sorted: SortedPictures = { pictures: [], large: [], tooLarge: [], wrong: [] };
  for (const file of files) {
    const picture = asPicture(file);
    if (!picture) sorted.wrong.push(file);
    else if (picture.size > MAX_PICTURE_BYTES) sorted.tooLarge.push(picture);
    else {
      sorted.pictures.push(picture);
      if (picture.size > LARGE_PICTURE_BYTES) sorted.large.push(picture);
    }
  }
  return sorted;
}

/** What to tell the user about the files that can't come in ("" when all can). */
export function refusedMessage({ tooLarge, wrong }: Pick<SortedPictures, "tooLarge" | "wrong">): string {
  const said: string[] = [];
  if (tooLarge.length === 1) said.push(`“${tooLarge[0].name}” is ${megabytes(tooLarge[0].size)}. The maximum picture size is ${megabytes(MAX_PICTURE_BYTES)}.`);
  else if (tooLarge.length) said.push(`${tooLarge.length} pictures are over the maximum size of ${megabytes(MAX_PICTURE_BYTES)}.`);
  if (wrong.length) said.push(`${wrong.length === 1 ? `“${wrong[0].name}” can't be added` : `${wrong.length} files can't be added`}. Use PNG, JPG, WebP, GIF or SVG pictures.`);
  return said.join(" ");
}

/** A picture's middle placed here; several dropped together step down and to the right. */
export const DROP_STEP = 20;

/**
 * For inside a pose, whose engine reads pixels only: an SVG as a PNG drawn at twice its size (less when that is over 4096 px);
 * any other picture as it is. `density`: the file's pixels per pixel of the picture's real size.
 */
export async function pixelPicture(file: File): Promise<{ file: File; density: number }> {
  if (file.type !== "image/svg+xml") return { file, density: 1 };
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const w = image.naturalWidth || 300, h = image.naturalHeight || 300, density = Math.min(2, 4096 / w, 4096 / h);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * density));
    canvas.height = Math.max(1, Math.round(h * density));
    canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error(`“${file.name}” could not be read`);
    return { file: new File([blob], file.name.replace(/\.svg$/i, "") + ".png", { type: "image/png" }), density };
  } finally { URL.revokeObjectURL(url); }
}

// A drag that began in this page: a library card's own picture also counts as a file to the browser, but isn't one from the computer.
let ownDrag = false;
/** The dragged thing is files from the computer. */
export const filesOver = (event: { dataTransfer: DataTransfer }) => !ownDrag && event.dataTransfer.types.includes("Files");
/**
 * For as long as the editor is open (the answer stops it): tells the page's own drags apart, and a file let go anywhere that doesn't
 * take it (the timeline, a panel…) does nothing, where the browser would open it in the project's place.
 */
export function watchFileDrags(): () => void {
  const own = (event: Event) => { ownDrag = event.type === "dragstart"; };
  const guard = (event: DragEvent) => {
    if (event.defaultPrevented || !event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "none";
  };
  const marks = ["dragstart", "dragend", "pointerdown"];
  for (const type of marks) window.addEventListener(type, own, true);
  window.addEventListener("dragover", guard);
  window.addEventListener("drop", guard);
  return () => {
    ownDrag = false;
    for (const type of marks) window.removeEventListener(type, own, true);
    window.removeEventListener("dragover", guard);
    window.removeEventListener("drop", guard);
  };
}
