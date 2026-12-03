/**
 * Shrink a photo before it is sent to the AI service. Phone photos are often 4-10 MB; ~1280 px on the long
 * side keeps small printed text readable, uploads far faster and uses much less of the free AI allowance.
 * Non-image data (e.g. PDFs) and anything that cannot be decoded is returned unchanged.
 */
export async function downscaleForAi(dataUrl: string, maxSide = 1280, quality = 0.85): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return dataUrl;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('decode failed'));
      el.src = dataUrl;
    });
    const longSide = Math.max(img.width, img.height);
    // Already small enough: keep the original bytes (no quality loss).
    if (longSide <= maxSide && dataUrl.length < 600_000) return dataUrl;
    const scale = Math.min(1, maxSide / longSide);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const out = canvas.toDataURL('image/jpeg', quality);
    return out.length < dataUrl.length ? out : dataUrl;
  } catch {
    return dataUrl;
  }
}
