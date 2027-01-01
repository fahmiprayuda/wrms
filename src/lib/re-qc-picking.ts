/** Aturan SC mengambil barang untuk QC ulang (Issue #113). Murni, dipakai server dan client. */
import { z } from 'zod';
import type { PositionStage } from '@/lib/item-position';
import { boxmatesOf, boxOrderOf, type ScBox } from '@/lib/sc-box';
import { ACTIVE_INSTRUCTION_STATUSES, INSTRUCTION_TYPE_LABELS, type InstructionStatus, type InstructionType, type PickEvidence } from '@/lib/rl-instruction';
import { isSameCode, rmasOfAwb, sharedAwbMessage, type AwbPackage } from '@/lib/shared-awb';
import { pcsText, type QtyWithPcs } from '@/lib/units';

export interface PickTicketState {
    type: InstructionType;
    status: InstructionStatus;
    sentToQcAt: Date | string | null;
    position: { stage: PositionStage; label: string };
}

/** Alasan barang tidak bisa diambil untuk QC ulang, atau null bila ada di daftar ambil. */
export function pickProblem(t: PickTicketState): string | null {
    if (t.type !== 'RE_QC') return `punya tiket ${INSTRUCTION_TYPE_LABELS[t.type]}, bukan QC Ulang.`;
    if (t.status === 'CANCELLED') return 'tiket QC Ulangnya dibatalkan RL. Kembalikan barangnya ke rak.';
    if (t.sentToQcAt) return 'sudah diserahkan ke QC.';
    if (t.status === 'OPEN') return 'tiket QC Ulangnya belum diterima. Terima dulu tiketnya.';
    if (t.status !== 'IN_PROGRESS') return 'tiket QC Ulangnya sudah ditutup.';
    if (t.position.stage === 'INVESTIGATION') return 'sedang dicari. Tutup kasusnya di QC Handover, tab Investigasi.';
    if (t.position.stage !== 'STORED') return `tidak sedang tersimpan di rak (posisi: ${t.position.label}).`;
    return null;
}

export interface ReQcTicket extends PickTicketState, QtyWithPcs {
    ticketId: string;
    ticketNumber: string;
    rmaNumber: string;
    /** Keterangan untuk barang dari paket susulan (Issue #139). */
    origin: string | null;
    /** Nama storage tempat barangnya sekarang. */
    storage: string | null;
    awbs: string[];
    sku: string;
    productName: string;
    binCode: string | null;
    reason: string | null;
    box: ScBox | null;
    /** Kasus "tidak ada di rak" yang masih dicari. */
    investigationId: string | null;
}

/** Urut bin supaya petugas berjalan searah rak. */
export const sortByBin = <T extends { binCode: string | null; rmaNumber: string }>(tickets: T[]): T[] =>
    [...tickets].sort(
        (a, b) =>
            (a.binCode ?? '~').localeCompare(b.binCode ?? '~', 'en', { numeric: true }) ||
            a.rmaNumber.localeCompare(b.rmaNumber, 'en', { numeric: true })
    );

/** Barang yang sudah di tangan petugas. No RMA dan bin ikut disimpan supaya tetap bisa disebut setelah tiketnya hilang. */
export type PickedItem = PickEvidence & { rmaNumber: string; binCode: string | null };

const pickedItemsSchema = z.array(
    z.object({
        ticketId: z.string(),
        method: z.enum(['SCAN', 'MANUAL']),
        scannedCode: z.string().optional(),
        manualReason: z.string().optional(),
        rmaNumber: z.string(),
        binCode: z.string().nullable(),
    })
);

/** Baca hasil scan dari browser. Bentuk yang tidak dikenal dibuang. */
export const parsePickedItems = (saved: unknown): PickedItem[] | null => pickedItemsSchema.safeParse(saved).data ?? null;

/**
 * Tiket yang diambil bersama barang ini: dirinya sendiri dan isi box-nya yang lain (Issue #123).
 * `problem` terisi bila ada isi box yang belum bisa ikut diambil.
 */
export function boxPick(ticket: ReQcTicket, tickets: ReQcTicket[]): { tickets: ReQcTicket[]; problem: string | null } {
    const { box, rmaNumber } = ticket;
    if (!box) return { tickets: [ticket], problem: null };
    const inBox = tickets.filter((t) => t.box?.id === box.id);
    for (const mate of boxmatesOf(box, rmaNumber)) {
        const active = inBox.filter((t) => t.rmaNumber === mate && ACTIVE_INSTRUCTION_STATUSES.includes(t.status));
        const reason = active.length === 0 ? 'belum punya tiket QC Ulang yang aktif.' : active.map(pickProblem).find((p) => p !== null);
        if (reason) return { tickets: [ticket], problem: `${rmaNumber} satu box dengan ${mate}, tetapi ${mate} ${reason}` };
    }
    return { tickets: inBox.filter((t) => !pickProblem(t)), problem: null };
}

/** Catat seluruh isi box sebagai sudah diambil dengan bukti yang sama. */
export const pickAll = (tickets: ReQcTicket[], evidence: Omit<PickEvidence, 'ticketId'>): PickedItem[] =>
    tickets.map(({ ticketId, rmaNumber, binCode }) => ({ ...evidence, ticketId, rmaNumber, binCode }));

const pickedText = (tickets: ReQcTicket[]) => [...new Set(tickets.map((t) => t.rmaNumber))].join(', ');

export type PickScan =
    | { kind: 'picked'; items: PickedItem[]; text: string }
    /** Kode yang sama untuk beberapa barang: petugas memilih yang dipegangnya (Issue #139). */
    | { kind: 'choose'; tickets: ReQcTicket[]; text: string }
    /** Barang yang sedang dicari ternyata ketemu: kasusnya ditutup dulu. */
    | { kind: 'found'; ticket: ReQcTicket; text: string }
    | { kind: 'warn' | 'error'; text: string };

/** Ambil satu barang beserta isi box-nya dengan scan. */
export function pickByScan(ticket: ReQcTicket, code: string, tickets: ReQcTicket[]): PickScan {
    const { tickets: together, problem } = boxPick(ticket, tickets);
    if (problem) return { kind: 'error', text: problem };
    return {
        kind: 'picked',
        items: pickAll(together, { method: 'SCAN', scannedCode: code }),
        text: `${pickedText(together)} sudah diambil dari ${ticket.binCode}${ticket.box ? ' (satu box)' : ''}.`,
    };
}

/** Hasil satu scan saat mengambil barang dari rak. */
export function scanPick(picked: PickedItem[], code: string, tickets: ReQcTicket[], awbPackages: AwbPackage[]): PickScan {
    // Semua RMA di AWB ikut dihitung, termasuk yang tidak perlu diambil: paket yang dipegang bisa salah satunya.
    const awbRmas = rmasOfAwb(awbPackages, code);
    if (awbRmas.length > 1) return { kind: 'error', text: sharedAwbMessage(code, awbRmas) };

    const byRma = tickets.filter((t) => isSameCode(t.rmaNumber, code));
    const matches = byRma.length > 0 ? byRma : tickets.filter((t) => t.awbs.some((awb) => isSameCode(awb, code)));
    if (matches.length === 0) {
        return { kind: 'error', text: `${code} tidak ada di daftar ambil: tidak punya tiket QC Ulang yang aktif. Kembalikan barangnya ke rak.` };
    }

    const ready = matches.filter((t) => !pickProblem(t));
    const left = ready.filter((t) => !picked.some((p) => p.ticketId === t.ticketId));
    if (ready.length > 1 && left.length > 0) {
        return { kind: 'choose', tickets: left, text: `${left[0].rmaNumber} punya ${ready.length} barang di daftar ambil. Pilih yang Anda pegang.` };
    }
    if (left.length > 0) return pickByScan(left[0], code, tickets);
    if (ready.length > 0) return { kind: 'warn', text: `${ready[0].rmaNumber} sudah di-scan.` };

    const missing = matches.find((t) => t.investigationId && t.status === 'IN_PROGRESS');
    if (missing) return { kind: 'found', ticket: missing, text: `${missing.rmaNumber} ketemu dan kembali ke daftar ambil.` };
    return { kind: 'error', text: `${matches[0].rmaNumber} tidak ada di daftar ambil: ${pickProblem(matches[0])}` };
}

const escapeHtml = (value: unknown) =>
    String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Daftar ambil untuk dibawa ke rak. Bukan surat jalan: serah terimanya belum terjadi. */
export function pickListHtml(tickets: ReQcTicket[], printedAt: string): string {
    const rows = sortByBin(tickets)
        .map(
            (t) => `
        <tr>
          <td class="check"></td>
          <td class="code">${escapeHtml(t.binCode ?? '-')}</td>
          <td class="code">${escapeHtml(t.rmaNumber)}${t.origin ? `<div class="sku">${escapeHtml(t.origin)}</div>` : ''}${t.box ? `<div class="sku">Box ${escapeHtml(boxOrderOf(t.box, t.rmaNumber))}</div>` : ''}</td>
          <td>${escapeHtml(t.productName)}<div class="sku">${escapeHtml(t.sku)}</div></td>
          <td class="qty">${escapeHtml(t.quantity)}<div class="sku">${escapeHtml(pcsText(t))}</div></td>
          <td>${escapeHtml(t.reason ?? '-')}</td>
        </tr>`
        )
        .join('');

    return `<!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="utf-8" />
      <title>Daftar Ambil QC Ulang</title>
      <style>
        @page { margin: 12mm; }
        body { margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 11pt; color: #000; }
        h1 { margin: 0; font-size: 15pt; }
        p { margin: 2mm 0 5mm; font-size: 10pt; }
        table { width: 100%; border-collapse: collapse; }
        th, td { padding: 2mm; border: 1px solid #64748b; text-align: left; vertical-align: top; }
        tr { break-inside: avoid; }
        .check { width: 8mm; }
        .code { font-family: 'Courier New', monospace; font-weight: bold; white-space: nowrap; }
        .sku { font-size: 9pt; }
        .qty { text-align: right; white-space: nowrap; }
      </style>
    </head>
    <body>
      <h1>DAFTAR AMBIL QC ULANG</h1>
      <p>${tickets.length} barang · dicetak ${escapeHtml(printedAt)} WIB · bukan surat jalan</p>
      <table>
        <thead><tr><th></th><th>Bin</th><th>No RMA</th><th>Produk</th><th>Qty</th><th>Alasan</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <script>window.onload = function () { window.print(); };</script>
    </body>
    </html>`;
}

/** Return false bila browser memblokir jendela cetak. */
export function printPickList(tickets: ReQcTicket[]): boolean {
    const win = window.open('', '_blank', 'width=820,height=700');
    if (!win) return false;
    const printedAt = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
    win.document.write(pickListHtml(tickets, printedAt));
    win.document.close();
    return true;
}
