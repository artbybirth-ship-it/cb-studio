/** A character's previewUrl is often its player page (player.html), not a picture: put in an <img> it shows the browser's broken-picture box. */
export const isPictureUrl = (url?: string | null): url is string => Boolean(url) && !/\.html?(?:[?#]|$)/i.test(url as string);
/** The url when it is a picture, else undefined. */
export const pictureOr = (url?: string | null): string | undefined => (isPictureUrl(url) ? url : undefined);
