import { describe, expect, it } from 'vitest';
import { newQcPhotoName, qcPhotoType } from '@/lib/qc-photo';

describe('newQcPhotoName', () => {
  const bytes = (text: string) => Buffer.from(text, 'latin1');

  it.each([
    ['image/jpeg', 'jpg', '\xff\xd8\xff\xe0\x00\x10JFIF'],
    ['image/png', 'png', '\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR'],
    ['image/webp', 'webp', 'RIFF\x24\x00\x00\x00WEBPVP8 '],
    ['image/gif', 'gif', 'GIF89a\x01\x00'],
  ])('isi %s disimpan sebagai .%s dan bisa dibuka lagi', (type, extension, content) => {
    const name = newQcPhotoName(bytes(content))!;
    expect(name.endsWith(`.${extension}`)).toBe(true);
    expect(qcPhotoType(name)).toBe(type);
  });

  it.each([
    ['file kosong', ''],
    ['teks', 'ini bukan foto'],
    ['HTML', '<html><script>'],
    ['SVG', '<svg xmlns="http://www.w3.org/2000/svg">'],
    ['PDF', '%PDF-1.7'],
    ['audio WAV', 'RIFF\x24\x00\x00\x00WAVEfmt '],
    ['PNG terpotong', '\x89PNG'],
  ])('menolak %s', (_, content) => {
    expect(newQcPhotoName(bytes(content))).toBeNull();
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
