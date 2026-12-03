import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

const toBase64 = (data: Blob | ArrayBuffer | Uint8Array): Promise<string> => {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart]);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      resolve(result.substring(result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
};

/**
 * Saves/exports a file.
 * - Browser: normal download.
 * - Android/iOS app: browser-style downloads do not work in a WebView, so the file is written to the
 *   app's cache and the system share sheet opens (Save to Files, Drive, email, ...).
 */
export async function saveFile(
  filename: string,
  data: Blob | ArrayBuffer | Uint8Array,
  mimeType = 'application/octet-stream',
): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return;
  }

  const written = await Filesystem.writeFile({
    path: filename,
    data: await toBase64(data),
    directory: Directory.Cache,
  });
  await Share.share({ title: filename, url: written.uri, dialogTitle: 'Save or share file' });
}
