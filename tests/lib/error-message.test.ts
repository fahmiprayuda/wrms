import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { errorMessage, isUnexpectedError } from '@/lib/error-message';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/auth-helper', () => ({ resolveAuthenticatedUserId: vi.fn() }));
import { errorResponse } from '@/lib/api-session';

const FALLBACK = 'Gagal menyimpan bukti serah terima.';
const zodError = z.object({ qty: z.number('Qty wajib diisi.') }).safeParse({}).error;
const prismaMessage = '\nInvalid `prisma.handoverManifest.create()` invocation in\n/Users/app/src/services/handover-service.ts:275:46';
const prismaError = new Prisma.PrismaClientKnownRequestError(prismaMessage, { code: 'P2002', clientVersion: '6' });

describe('pesan error untuk user (Issue #107)', () => {
    it.each([
        ['aturan bisnis', new Error('Tandai sebagai selisih.'), 'Tandai sebagai selisih.'],
        ['validasi Zod', zodError, 'Qty wajib diisi.'],
    ])('%s tampil utuh dengan status dari route', async (_, error, message) => {
        expect(errorMessage(error, FALLBACK)).toBe(message);
        expect(isUnexpectedError(error)).toBe(false);
        expect(errorResponse(error, FALLBACK).status).toBe(400);
        expect(errorResponse(error, FALLBACK, 403).status).toBe(403);
    });

    it.each([
        ['Prisma: request', prismaError],
        ['Prisma: tidak dikenal', new Prisma.PrismaClientUnknownRequestError(prismaMessage, { clientVersion: '6' })],
        ['Prisma: validasi', new Prisma.PrismaClientValidationError(prismaMessage, { clientVersion: '6' })],
        ['Prisma: koneksi', new Prisma.PrismaClientInitializationError(prismaMessage, '6')],
        ['TypeError', new TypeError("Cannot read properties of undefined (reading 'id')")],
        ['error dengan code', Object.assign(new Error("ENOENT: no such file, open '/srv/uploads/qc/a.png'"), { code: 'ENOENT' })],
        ['Error tanpa pesan', new Error()],
        ['bukan error', 'teks bebas'],
        ['undefined', undefined],
    ])('%s diganti pesan umum dan status 500', async (_, error) => {
        const response = errorResponse(error, FALLBACK);
        expect(await response.json()).toEqual({ error: FALLBACK });
        expect(response.status).toBe(500);
    });

    it('error yang dibungkus ulang memakai pesan pembungkus dan status dari penyebabnya', async () => {
        const wrap = (cause: unknown) => new Error(`RMA1: ${errorMessage(cause, 'gagal disimpan.')}`, { cause });

        const database = errorResponse(wrap(prismaError), FALLBACK);
        expect(await database.json()).toEqual({ error: 'RMA1: gagal disimpan.' });
        expect(database.status).toBe(500);

        const rule = errorResponse(wrap(new Error('Bin tidak aktif.')), FALLBACK);
        expect(await rule.json()).toEqual({ error: 'RMA1: Bin tidak aktif.' });
        expect(rule.status).toBe(400);
    });
});
