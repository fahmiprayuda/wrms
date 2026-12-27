/** Aturan penyimpanan foto QC (Issue #91). Hanya untuk server. */
import { randomBytes } from 'node:crypto';
import path from 'node:path';

/** Di luar `public/`: isinya baru dikenali Next.js setelah restart dan bisa dibuka tanpa login. */
export const QC_PHOTO_DIR = path.join(process.cwd(), 'uploads', 'qc');

const EXTENSION_BY_TYPE = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
]);

/** `jpeg` dan `jfif` hanya ada di foto lama, yang ekstensinya diambil dari nama file petugas. */
const TYPE_BY_EXTENSION = new Map([
  ...[...EXTENSION_BY_TYPE].map(([type, extension]) => [extension, type] as const),
  ['jpeg', 'image/jpeg'],
  ['jfif', 'image/jpeg'],
]);

/** Jenis foto dari byte pembuka filenya, atau null. Jenis yang dikirim browser hanya menebak dari nama file. */
function photoTypeOf(content: Buffer): string | null {
  const text = (start: number, end: number) => content.toString('latin1', start, end);
  if (text(0, 3) === '\xff\xd8\xff') return 'image/jpeg';
  if (text(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
  if (['GIF87a', 'GIF89a'].includes(text(0, 6))) return 'image/gif';
  return null;
}

/** Nama file baru sesuai isinya, atau null bila isinya bukan foto yang diizinkan. */
export function newQcPhotoName(content: Buffer): string | null {
  const extension = EXTENSION_BY_TYPE.get(photoTypeOf(content) ?? '');
  return extension ? `qc-${Date.now()}-${randomBytes(4).toString('hex')}.${extension}` : null;
}

/** Content type foto, atau null bila namanya bukan nama foto QC. Nama yang lolos aman dipakai sebagai path. */
export function qcPhotoType(filename: string): string | null {
  const extension = /^qc-\d+-[0-9a-f]{8}\.([a-z]+)$/.exec(filename)?.[1];
  return (extension && TYPE_BY_EXTENSION.get(extension)) || null;
}
