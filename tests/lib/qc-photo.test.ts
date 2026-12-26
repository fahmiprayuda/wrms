import { describe, expect, it } from 'vitest';
import { newQcPhotoName, qcPhotoType } from '@/lib/qc-photo';

describe('newQcPhotoName', () => {
  it.each([
    ['image/jpeg', 'jpg'],
    ['image/png', 'png'],
    ['image/webp', 'webp'],
    ['image/gif', 'gif'],
  ])('%s disimpan sebagai .%s dan bisa dibuka lagi', (type, extension) => {
    const name = newQcPhotoName(type)!;
    expect(name.endsWith(`.${extension}`)).toBe(true);
    expect(qcPhotoType(name)).toBe(type);
  });

  it.each(['text/html', 'image/svg+xml', 'application/pdf', ''])('menolak jenis file "%s"', (type) => {
    expect(newQcPhotoName(type)).toBeNull();
  });
});

describe('qcPhotoType', () => {
  it.each(['qc-1798285201431-f63a58fc.jpeg', 'qc-1798285201431-f63a58fc.jfif'])('foto lama %s tetap dikenali', (name) => {
    expect(qcPhotoType(name)).toBe('image/jpeg');
  });

  it.each([
    '../../.env',
    '..%2F..%2F.env',
    '.env',
    'qc-1798285201431-f63a58fc.html',
    'qc-1798285201431-f63a58fc.png/../../.env',
    'qc-1798285201431-f63a58fc.png\n',
    'qc-1798285201431-f63a58fc.png.html',
    'foto.png',
  ])('menolak %j', (name) => {
    expect(qcPhotoType(name)).toBeNull();
  });
});
