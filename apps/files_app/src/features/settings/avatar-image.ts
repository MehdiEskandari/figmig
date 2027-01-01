export const avatarPreviewSize = 200;
export const avatarOutputSize = 500;
export const avatarMaxBytes = 2 * 1024 * 1024;
export interface AvatarTransform { zoom: number | null; x: number; y: number }
export interface AvatarImage { image: HTMLImageElement; release(): void }

export function avatarGeometry(width: number, height: number, zoom: number | null = null, x = 0, y = 0) {
  const scale = zoom === null ? avatarPreviewSize / Math.min(width, height)
    : Math.pow(10000, Math.max(-0.5, Math.min(1, zoom)));
  return { width: width * scale, height: height * scale,
    x: (avatarPreviewSize - width * scale) / 2 + x, y: (avatarPreviewSize - height * scale) / 2 + y };
}
export function paintAvatar(canvas: HTMLCanvasElement, image: HTMLImageElement, transform: AvatarTransform, size = avatarPreviewSize) {
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error("Couldn't prepare your image");
  const bounds = avatarGeometry(image.naturalWidth, image.naturalHeight, transform.zoom, transform.x, transform.y);
  const ratio = size / avatarPreviewSize;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, bounds.x * ratio, bounds.y * ratio, bounds.width * ratio, bounds.height * ratio);
}
export async function readAvatarFile(file: File): Promise<AvatarImage> {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error('Choose a PNG, JPG, WebP, or GIF image');
  if (file.size > avatarMaxBytes) throw new Error('Avatar must be under 2 MB');
  const url = URL.createObjectURL(file); let released = false;
  const release = () => { if (!released) { released = true; URL.revokeObjectURL(url); } };
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Couldn't open this image. Choose another file."));
      image.src = url;
    });
    if (Math.min(image.naturalWidth, image.naturalHeight) < avatarOutputSize) throw new Error('Your profile image must be at least 500×500px');
    if (image.naturalWidth * image.naturalHeight > 40000000) throw new Error('Choose an image smaller than 40 megapixels');
    return { image, release };
  } catch (error) { release(); throw error; }
}
export async function exportAvatar(image: HTMLImageElement, transform: AvatarTransform): Promise<File> {
  const canvas = document.createElement('canvas'); paintAvatar(canvas, image, transform, avatarOutputSize);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error("Couldn't prepare your image. Please try again.");
  if (blob.size > avatarMaxBytes) throw new Error('Cropped image must be under 2 MB');
  return new File([blob], 'avatar.png', { type: 'image/png' });
}
export function pickAvatarFile(signal: AbortSignal): Promise<File | null> {
  return new Promise(resolve => {
    if (signal.aborted) { resolve(null); return; }
    const input = document.createElement('input'); input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp,image/gif'; input.hidden = true;
    document.body.append(input);
    let settled = false; let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (file?: File) => {
      if (settled) return;
      settled = true; clearTimeout(timer); window.removeEventListener('focus', onFocus);
      signal.removeEventListener('abort', onAbort); input.remove(); resolve(file || null);
    };
    const onFocus = () => { timer = setTimeout(() => finish(input.files?.[0]), 500); };
    const onAbort = () => finish();
    input.addEventListener('change', () => finish(input.files?.[0]), { once: true });
    input.addEventListener('cancel', () => finish(), { once: true });
    window.addEventListener('focus', onFocus, { once: true }); signal.addEventListener('abort', onAbort, { once: true });
    input.click();
  });
}
