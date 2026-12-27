import type { Session } from 'next-auth';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const findUniqueMock = vi.fn();

vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findUnique: (...args: unknown[]) => findUniqueMock(...args),
    },
  },
}));

import { findActiveUser, resolveAuthenticatedUserId } from '@/lib/auth-helper';

describe('resolveAuthenticatedUserId', () => {
  beforeEach(() => {
    findUniqueMock.mockReset();
  });

  it('mengembalikan null jika session kosong', async () => {
    expect(await resolveAuthenticatedUserId(null)).toBeNull();
  });

  it('mengembalikan user id langsung jika masih terdaftar dan aktif di DB', async () => {
    findUniqueMock.mockResolvedValueOnce({ id: 'user-valid', isActive: true });

    const id = await resolveAuthenticatedUserId({
      user: { id: 'user-valid', email: 'admin@wrms.id', name: 'Admin', role: 'SUPER_ADMIN' },
      expires: '2026-12-31',
    } as unknown as Session);

    expect(id).toBe('user-valid');
    expect(findUniqueMock).toHaveBeenCalledTimes(1);
  });

  it('fallback lookup ke email jika user id di cookie JWT sudah stale setelah re-seed DB', async () => {
    findUniqueMock
      .mockResolvedValueOnce(null) // lookup by stale id gagal
      .mockResolvedValueOnce({ id: 'user-fresh-cuid', isActive: true }); // lookup by email berhasil

    const id = await resolveAuthenticatedUserId({
      user: { id: 'user-stale-id', email: 'admin@wrms.id', name: 'Admin', role: 'SUPER_ADMIN' },
      expires: '2026-12-31',
    } as unknown as Session);

    expect(id).toBe('user-fresh-cuid');
    expect(findUniqueMock).toHaveBeenCalledTimes(2);
  });

  it('mengembalikan null jika user tidak ditemukan baik lewat id maupun email', async () => {
    findUniqueMock.mockResolvedValue(null);

    const id = await resolveAuthenticatedUserId({
      user: { id: 'ghost', email: 'ghost@wrms.id', name: 'Ghost', role: 'OPERATOR' },
      expires: '2026-12-31',
    } as unknown as Session);

    expect(id).toBeNull();
  });

  it('peran diambil dari database, dan akun nonaktif dianggap tidak ada (Issue #105)', async () => {
    findUniqueMock.mockResolvedValueOnce({ id: 'u1', role: 'REVERSE_LOGISTIC', isActive: true });
    expect(await findActiveUser({ id: 'u1', email: 'a@wrms.id' })).toEqual({ id: 'u1', role: 'REVERSE_LOGISTIC' });

    findUniqueMock.mockResolvedValue({ id: 'u1', role: 'OPERATOR', isActive: false });
    expect(await findActiveUser({ id: 'u1', email: 'a@wrms.id' })).toBeNull();
  });
});
