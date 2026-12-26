import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-session';
import { QC_PHOTO_DIR, qcPhotoType } from '@/lib/qc-photo';

const notFound = () => NextResponse.json({ error: 'Foto tidak ditemukan.' }, { status: 404 });

/** Foto QC, hanya untuk user yang login. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ filename: string }> }) {
  const user = await requireUser();
  if (user.response) return user.response;

  const { filename } = await params;
  const type = qcPhotoType(filename);
  if (!type) return notFound();

  // Isi foto tidak pernah berubah. `no-cache` tetap menanyakan server, jadi foto tidak terbuka dari cache setelah logout.
  const etag = `"${filename}"`;
  const headers = { 'Cache-Control': 'private, no-cache', ETag: etag };
  if (req.headers.get('if-none-match') === etag) return new NextResponse(null, { status: 304, headers });

  try {
    const photo = await readFile(path.join(QC_PHOTO_DIR, filename));
    return new NextResponse(photo, {
      headers: { ...headers, 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return notFound();
    console.error('Error reading QC photo:', error);
    return NextResponse.json({ error: 'Gagal membuka foto QC.' }, { status: 500 });
  }
}
