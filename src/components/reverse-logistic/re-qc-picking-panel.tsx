'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import { AlertTriangle, CheckCircle2, Printer, ScanBarcode, X } from 'lucide-react';
import { fieldClass } from '@/components/reverse-logistic/ticket-table';
import { PrintLink } from '@/components/surat-jalan/print-link';
import { Button } from '@/components/ui/button';
import { DraftNotice } from '@/components/ui/draft-notice';
import { OriginTag } from '@/components/ui/origin-tag';
import { PcsNote } from '@/components/ui/pcs-note';
import { ScanChoices } from '@/components/ui/scan-choices';
import { PicSelect } from '@/components/ui/pic-select';
import { BoxTag } from '@/components/ui/box-cell';
import type { PicOption } from '@/lib/pic';
import {
  boxPick,
  parsePickedItems,
  pickAll,
  pickByScan,
  pickProblem,
  printPickList,
  scanPick,
  sortByBin,
  type PickedItem,
  type ReQcTicket,
} from '@/lib/re-qc-picking';
import type { AwbPackage } from '@/lib/shared-awb';
import { useFormDraft } from '@/lib/use-form-draft';

const NOTHING_PICKED: PickedItem[] = [];
const MIN_REASON = 5;

interface RowForm {
  ticketId: string;
  kind: 'MANUAL' | 'MISSING';
  text: string;
}

const ROW_FORMS = {
  MANUAL: { label: 'Alasan tidak bisa di-scan', placeholder: 'Contoh: label barcode sobek', submit: 'Tandai Diambil' },
  MISSING: { label: 'Catatan barang tidak ditemukan', placeholder: 'Contoh: rak sudah dicek, barangnya tidak ada', submit: 'Laporkan' },
} as const;

async function post(url: string, body: object) {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    // Balasan server tidak sampai, jadi hasilnya belum pasti.
    throw new Error('Koneksi ke server terputus. Periksa daftarnya sebelum mencoba lagi.');
  }
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'Gagal menyimpan. Coba lagi.');
  return json;
}

/** SC mengambil barang QC ulang dari rak dengan scan, lalu menyerahkannya ke QC sekali di akhir (Issue #113). */
export function ReQcPickingPanel({ tickets: serverTickets, awbPackages, officers, pics, userId }: {
  tickets: ReQcTicket[];
  awbPackages: AwbPackage[];
  officers: { id: string; name: string; presence: string }[];
  /** Pilihan PIC Out. */
  pics: PicOption[];
  userId: string;
}) {
  const router = useRouter();
  const { values: draft, setValues: setDraft, restored, reset } = useFormDraft<PickedItem[]>({
    key: `wrms_re_qc_picking_v1:${userId}`,
    base: 'v1',
    initial: () => NOTHING_PICKED,
    parse: parsePickedItems,
  });
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'warn' | 'error'; text: string } | null>(null);
  /** Satu kode untuk beberapa barang, menunggu petugas memilih. */
  const [choice, setChoice] = useState<{ code: string; text: string; ticketIds: string[] } | null>(null);
  const [rowForm, setRowForm] = useState<RowForm | null>(null);
  const [receiverId, setReceiverId] = useState('');
  const [picId, setPicId] = useState(userId);
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<{ id: string; message: string } | null>(null);
  /** Hasil aksi yang baru tersimpan, dipakai sambil menunggu data server diperbarui. */
  const [patched, setPatched] = useState<{ from: ReQcTicket[]; tickets: ReQcTicket[] } | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);

  const tickets = patched?.from === serverTickets ? patched.tickets : serverTickets;
  const patch = (ids: string[], changes: Partial<ReQcTicket>) =>
    setPatched({ from: serverTickets, tickets: tickets.map((t) => (ids.includes(t.ticketId) ? { ...t, ...changes } : t)) });

  const toPick = sortByBin(tickets.filter((t) => !pickProblem(t)));
  const searching = tickets.filter((t) => t.investigationId && t.status === 'IN_PROGRESS');
  const waiting = tickets.filter((t) => t.type === 'RE_QC' && t.status === 'OPEN').length;

  const byId = new Map(tickets.map((t) => [t.ticketId, t]));
  const isReady = (p: PickedItem) => {
    const ticket = byId.get(p.ticketId);
    return Boolean(ticket && !pickProblem(ticket));
  };
  const picked = draft.filter(isReady);
  // Sudah di tangan petugas, tapi tiketnya dibatalkan RL atau sudah diproses orang lain.
  const gone = draft.filter((p) => !isReady(p));

  if (toPick.length + searching.length + waiting + gone.length === 0 && !issued) return null;

  const add = (items: PickedItem[]) =>
    setDraft((prev) => [...prev.filter((p) => !items.some((i) => i.ticketId === p.ticketId)), ...items]);
  const remove = (ids: string[]) => setDraft((prev) => prev.filter((p) => !ids.includes(p.ticketId)));
  const focusScan = () => scanRef.current?.focus();

  /** Jalankan aksi ke server. Datanya selalu dimuat ulang, juga saat gagal, karena biasanya berarti tiketnya berubah. */
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setFeedback(null);
    try {
      await action();
    } catch (e) {
      setFeedback({ tone: 'error', text: (e as Error).message });
    } finally {
      setBusy(false);
      router.refresh();
      focusScan();
    }
  }

  function handleScan(raw: string, chosen?: ReQcTicket) {
    const code = raw.toUpperCase();
    const result = chosen ? pickByScan(chosen, code, tickets) : scanPick(picked, code, tickets, awbPackages);
    setChoice(null);
    if (result.kind === 'choose') {
      setFeedback(null);
      setChoice({ code, text: result.text, ticketIds: result.tickets.map((t) => t.ticketId) });
    } else if (result.kind === 'picked') {
      add(result.items);
      setFeedback({ tone: 'ok', text: result.text });
    } else if (result.kind === 'found') {
      const { ticketId, rmaNumber, binCode, investigationId } = result.ticket;
      void run(async () => {
        await post('/api/investigations', { investigationId, action: 'FOUND_AT_QC', scannedCode: code });
        patch([ticketId], { investigationId: null, position: { stage: 'STORED', label: 'Tersimpan' } });
        add([{ ticketId, rmaNumber, binCode, method: 'SCAN', scannedCode: code }]);
        setFeedback({ tone: 'ok', text: result.text });
      });
    } else {
      setFeedback({ tone: result.kind, text: result.text });
      // Tiketnya bisa baru saja dibuat atau diterima petugas lain.
      if (result.kind === 'error') router.refresh();
    }
  }

  function submitRowForm(e: React.FormEvent, ticket: ReQcTicket) {
    e.preventDefault();
    if (!rowForm) return;
    const text = rowForm.text.trim();
    const { ticketId } = ticket;
    if (rowForm.kind === 'MANUAL') {
      const { tickets: together, problem } = boxPick(ticket, tickets);
      if (problem) {
        setFeedback({ tone: 'error', text: problem });
        return;
      }
      add(pickAll(together, { method: 'MANUAL', manualReason: text }));
      setRowForm(null);
      setFeedback({ tone: 'ok', text: `${together.map((t) => t.rmaNumber).join(', ')} ditandai diambil tanpa scan.` });
      focusScan();
      return;
    }
    void run(async () => {
      const json = await post(`/api/reverse-logistic/${ticketId}/missing`, { notes: text });
      patch([ticketId], { position: { stage: 'INVESTIGATION', label: 'Investigasi' } });
      setRowForm(null);
      setFeedback({ tone: 'warn', text: json.message });
    });
  }

  const submit = () =>
    run(async () => {
      const items = picked.map(({ ticketId, method, scannedCode, manualReason }) => ({ ticketId, method, scannedCode, manualReason }));
      const json = await post('/api/re-qc-handover', { items, receiverId, picId: picId || undefined });
      const ids = items.map((i) => i.ticketId);
      patch(ids, { sentToQcAt: new Date() });
      remove(ids);
      setIssued({ id: json.data.id, message: json.message });
    });

  function print() {
    if (!printPickList(toPick)) {
      setFeedback({ tone: 'error', text: 'Jendela cetak diblokir browser. Izinkan pop-up untuk halaman ini, lalu coba lagi.' });
    }
  }

  return (
    <section aria-label="Ambil barang QC Ulang" className="rounded-lg bg-white border border-slate-200 shadow-2xs text-xs">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Ambil Barang QC Ulang</h2>
          <p className="text-slate-600">
            {picked.length} dari {toPick.length} barang sudah diambil. Barang tetap tercatat di rak sampai diserahkan ke QC.
          </p>
        </div>
        <Button size="sm" variant="outline" className="gap-1.5" disabled={toPick.length === 0} onClick={print}>
          <Printer className="w-3.5 h-3.5" />
          Cetak Daftar Ambil
        </Button>
      </header>

      <div className="p-4 space-y-3">
        {issued && (
          <p role="status" className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-md border bg-emerald-50 border-emerald-200 font-medium text-emerald-800">
            {issued.message} <PrintLink type="qc-ulang" id={issued.id} />
          </p>
        )}
        {restored && !issued && picked.length > 0 && <DraftNotice onStartOver={reset} disabled={busy} />}

        {gone.length > 0 && (
          <div role="alert" className="flex items-start justify-between gap-3 px-3 py-2 rounded-md border bg-amber-50 border-amber-200 text-amber-900">
            <ul className="space-y-0.5">
              {gone.map((p) => {
                const ticket = byId.get(p.ticketId);
                return (
                  <li key={p.ticketId}>
                    <strong className="font-mono">{p.rmaNumber}</strong>{' '}
                    {ticket ? pickProblem(ticket) : 'tiket QC Ulangnya sudah tidak aktif. Kembalikan barangnya ke rak.'}
                    {!ticket?.sentToQcAt && p.binCode && <> Bin asal: <strong className="font-mono">{p.binCode}</strong>.</>}
                  </li>
                );
              })}
            </ul>
            <button type="button" className="font-semibold hover:underline" onClick={() => remove(gone.map((p) => p.ticketId))}>
              Tutup
            </button>
          </div>
        )}

        {(toPick.length > 0 || searching.length > 0) && (
          <form
            className="space-y-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              const input = scanRef.current!;
              const code = input.value.trim();
              if (!code || busy) return;
              input.value = '';
              handleScan(code);
            }}
          >
            <label htmlFor="re-qc-scan" className="flex items-center gap-2 font-bold text-slate-800">
              <ScanBarcode className="w-4 h-4 text-[#0A66C2]" />
              Scan No RMA atau AWB saat mengambil barang
            </label>
            <input
              id="re-qc-scan"
              ref={scanRef}
              autoFocus
              autoComplete="off"
              placeholder="Scan, atau ketik lalu Enter"
              className={clsx(fieldClass, 'w-full h-11 font-mono text-sm uppercase placeholder:normal-case')}
            />
          </form>
        )}

        {feedback && (
          <p
            role={feedback.tone === 'error' ? 'alert' : 'status'}
            className={clsx(
              'flex items-start gap-2 px-3 py-2 rounded-md border',
              feedback.tone === 'ok' && 'bg-emerald-50 border-emerald-200 text-emerald-800',
              feedback.tone === 'warn' && 'bg-amber-50 border-amber-200 text-amber-900',
              feedback.tone === 'error' && 'bg-rose-50 border-rose-200 text-rose-800'
            )}
          >
            {feedback.tone === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            {feedback.text}
          </p>
        )}

        {choice && (
          <ScanChoices
            text={choice.text}
            choices={choice.ticketIds.flatMap((id) => byId.get(id) ?? []).map((t) => ({
              id: t.ticketId,
              label: [t.binCode, t.storage, `${t.quantity} qty`, t.origin].filter(Boolean).join(' · '),
            }))}
            onPick={(id) => {
              handleScan(choice.code, byId.get(id));
              focusScan();
            }}
            onCancel={() => {
              setChoice(null);
              focusScan();
            }}
          />
        )}

        {waiting > 0 && <p className="text-slate-600">{waiting} tiket QC Ulang belum diterima. Terima dulu di tabel tiket supaya masuk daftar ini.</p>}

        {searching.length > 0 && (
          <p className="text-slate-600">
            Sedang dicari:{' '}
            <strong className="font-mono text-slate-900">{searching.map((t) => t.rmaNumber).join(', ')}</strong>. Scan di sini kalau
            ketemu, atau tutup kasusnya di{' '}
            <Link href="/qc-handover?lane=INVESTIGATION" className="font-semibold text-[#0A66C2] hover:underline">tab Investigasi</Link>.
          </p>
        )}
      </div>

      {toPick.length > 0 && (
        <>
          <div className="max-h-[50vh] overflow-auto border-t border-slate-200">
            <table className="w-full text-left">
              <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600">
                <tr>
                  {['Bin', 'No RMA', 'Produk', 'Qty', 'Alasan', 'Pengambilan'].map((h) => (
                    <th key={h} className="py-2 px-3 font-semibold whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800">
                {toPick.map((t) => {
                  const row = picked.find((p) => p.ticketId === t.ticketId);
                  const form = rowForm?.ticketId === t.ticketId && !row ? rowForm : null;
                  const openForm = (kind: RowForm['kind']) => setRowForm({ ticketId: t.ticketId, kind, text: '' });
                  return (
                    <tr key={t.ticketId} className={clsx('align-top', row && 'bg-emerald-50/60')}>
                      <td className="py-2.5 px-3 font-mono font-bold whitespace-nowrap">
                        {t.binCode}
                        <div className="font-sans font-normal text-slate-600">{t.storage}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold whitespace-nowrap">
                        {t.rmaNumber}
                        <OriginTag origin={t.origin} />
                        <BoxTag box={t.box} rmaNumber={t.rmaNumber} />
                      </td>
                      <td className="py-2.5 px-3">
                        {t.productName}
                        <div className="text-slate-500">{t.sku}</div>
                      </td>
                      <td className="py-2.5 px-3 font-bold">{t.quantity}<PcsNote item={t} /></td>
                      <td className="py-2.5 px-3">{t.reason ?? '-'}</td>
                      <td className="py-2.5 px-3 min-w-56">
                        {row && (
                          <div className="flex items-start justify-between gap-2 font-semibold text-emerald-800">
                            <span>
                              {row.method === 'SCAN' ? 'Sudah di-scan' : 'Diambil tanpa scan'}
                              {row.manualReason && <span className="block font-normal text-slate-600">{row.manualReason}</span>}
                            </span>
                            <button
                              type="button"
                              aria-label={`Batal ambil ${t.rmaNumber}`}
                              title="Batal ambil"
                              disabled={busy}
                              onClick={() => {
                                // Isi satu box diambil dan dikembalikan bersama.
                                remove(boxPick(t, tickets).tickets.map((b) => b.ticketId));
                                setFeedback(null);
                                focusScan();
                              }}
                              className="text-slate-500 hover:text-rose-700"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                        {!row && !form && (
                          <div className="flex gap-3 font-semibold text-[#0A66C2]">
                            <button type="button" aria-label={`Barcode rusak ${t.rmaNumber}`} className="hover:underline" onClick={() => openForm('MANUAL')}>
                              Barcode rusak
                            </button>
                            <button type="button" aria-label={`Tidak ditemukan ${t.rmaNumber}`} className="hover:underline" onClick={() => openForm('MISSING')}>
                              Tidak ditemukan
                            </button>
                          </div>
                        )}
                        {form && (
                          <form className="space-y-1.5" onSubmit={(e) => submitRowForm(e, t)}>
                            <input
                              autoFocus
                              autoComplete="off"
                              aria-label={`${ROW_FORMS[form.kind].label} ${t.rmaNumber}`}
                              placeholder={ROW_FORMS[form.kind].placeholder}
                              maxLength={300}
                              value={form.text}
                              onChange={(e) => setRowForm({ ...form, text: e.target.value })}
                              onKeyDown={(e) => e.key === 'Escape' && setRowForm(null)}
                              className={clsx(fieldClass, 'w-full')}
                            />
                            <div className="flex gap-1.5">
                              <Button size="sm" type="submit" disabled={busy || form.text.trim().length < MIN_REASON}>
                                {ROW_FORMS[form.kind].submit}
                              </Button>
                              <Button size="sm" type="button" variant="ghost" onClick={() => setRowForm(null)}>Batal</Button>
                            </div>
                          </form>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <footer className="flex flex-wrap items-end justify-end gap-3 px-4 py-3 border-t border-slate-200 bg-slate-50 rounded-b-lg">
            {picked.length > 0 && picked.length < toPick.length && (
              <p className="text-slate-600 mr-auto self-center">{toPick.length - picked.length} barang belum diambil dan tetap ada di daftar ini.</p>
            )}
            <PicSelect label="PIC Out" options={pics} value={picId} onChange={setPicId} />
            <div className="space-y-1 min-w-56">
              <label htmlFor="re-qc-receiver" className="block font-semibold text-slate-700">
                Petugas QC penerima<span className="text-rose-500 ml-0.5">*</span>
              </label>
              <select
                id="re-qc-receiver"
                value={receiverId}
                onChange={(e) => setReceiverId(e.target.value)}
                className={clsx(fieldClass, 'w-full bg-white')}
              >
                <option value="" disabled>{officers.length === 0 ? 'Belum ada petugas QC aktif' : 'Pilih petugas QC'}</option>
                {officers.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.presence})</option>)}
              </select>
            </div>
            <Button onClick={submit} disabled={picked.length === 0 || !receiverId} isLoading={busy}>
              Serahkan {picked.length} Barang ke QC
            </Button>
          </footer>
        </>
      )}
    </section>
  );
}
