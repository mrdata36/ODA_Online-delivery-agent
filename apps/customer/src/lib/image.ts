/**
 * Resizes an image file client-side to at most `maxDim` (default 256px) on its longest edge
 * and encodes it as JPEG so avatars remain lightweight URL-backed uploads (never DB base64).
 */
export function resizeAvatarToBlob(file: File, maxDim = 256): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Imeshindikana kuchakata picha.'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        blob => {
          if (blob) resolve(blob);
          else reject(new Error('Imeshindikana kutengeneza picha.'));
        },
        'image/jpeg',
        0.85,
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Imeshindikana kusoma picha.'));
    };
    img.src = objectUrl;
  });
}

export function resolveMediaUrl(url: string | null | undefined, apiUrl: string): string | null {
  if (!url) return null;
  if (url.startsWith('/uploads/')) return `${apiUrl.replace(/\/+$/, '')}${url}`;
  return url;
}
