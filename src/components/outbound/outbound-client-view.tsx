'use client';

import { PrintLink } from '@/components/surat-jalan/print-link';
import { ActionNotice, useCanPerform } from '@/components/ui/action-gate';
import React, { useState } from 'react';
import { useUrlTab } from '@/lib/use-url-tab';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import { Button } from '@/components/ui/button';
import { AWB_OPTIONAL_TYPES, sameText } from '@/lib/koli';
import { INSTRUCTION_TYPE_LABELS, type InstructionType } from '@/lib/rl-instruction';
import { qtyText, type QtyWithPcs } from '@/lib/units';

export interface PendingManifest {
  id: string;
  manifestNumber: string;
  receivedByOutboundName: string | null;
  handedOverBy: { name: string };
  returnItems: (QtyWithPcs & {
    id: string;
    productName: string;
    packageCode: string | null;
    returnOrder: { rmaNumber: string };
  })[];
}

export interface OutboundKoli {
  code: string;
  weightKg: number | null;
  blockReason: string | null;
  items: (QtyWithPcs & {
    id: string;
    rmaNumber: string;
    productName: string;
    type: InstructionType | null;
    destinationName: string | null;
    logisticsPartner: string | null;
    outboundAwb: string | null;
  })[];
}

const inputClass =
  'h-9 px-3 bg-slate-50 border border-slate-300 rounded-md text-xs text-slate-900 focus:outline-none focus:border-[#0A66C2]';
const card = 'rounded-lg bg-white border border-slate-200 shadow-2xs';

export function OutboundClientView({ manifests, kolis }: { manifests: PendingManifest[]; kolis: OutboundKoli[] }) {
  const router = useRouter();
  const canAct = useCanPerform('OUTBOUND');
  const [tab, setTab] = useUrlTab('tab', ['receive', 'courier'], manifests.length ? 'receive' : 'courier');
  const [picked, setPicked] = useState<string[]>([]);
  const [scan, setScan] = useState('');
  const [logistics, setLogistics] = useState('');
  const [courierName, setCourierName] = useState('');
  const [awbs, setAwbs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string; courierManifestId?: string } | null>(null);

  // Pilihan lama yang koli-nya sudah hilang atau tertahan tidak ikut terkirim.
  const selected = kolis.filter((k) => picked.includes(k.code) && !k.blockReason);
  const selectedItems = selected.flatMap((k) => k.items);
  const rmas = [...new Set(selectedItems.map((i) => i.rmaNumber))].map((rmaNumber) => {
    const items = selectedItems.filter((i) => i.rmaNumber === rmaNumber);
    return {
      rmaNumber,
      fromRl: items.find((i) => i.outboundAwb)?.outboundAwb ?? null,
      optional: items.every((i) => i.type && AWB_OPTIONAL_TYPES.includes(i.type)),
    };
  });

  async function send(url: string, method: string, body: object, onDone?: (json: { message: string; data?: { id: string } }) => void) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setNotice({ ok: true, text: json.message });
      onDone?.(json);
      router.refresh();
    } catch (e) {
      setNotice({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const toggle = (code: string) => setPicked((p) => (p.includes(code) ? p.filter((c) => c !== code) : [...p, code]));

  function submitScan(e: React.FormEvent) {
    e.preventDefault();
    const koli = kolis.find((k) => sameText(k.code, scan));
    if (!koli) return setNotice({ ok: false, text: `Koli "${scan}" tidak ada di Outbound.` });
    if (koli.blockReason) return setNotice({ ok: false, text: `Koli ${koli.code}: ${koli.blockReason}` });
    setPicked((p) => (p.includes(koli.code) ? p : [...p, koli.code]));
    setScan('');
    setNotice(null);
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void send(
      '/api/courier-handover',
      'POST',
      { logisticsPartner: logistics, courierName, packageCodes: selected.map((k) => k.code), awbs },
      (json) => {
        setNotice({ ok: true, text: json.message, courierManifestId: json.data?.id });
        setPicked([]);
        setAwbs({});
        setCourierName('');
      }
    );
  };

  const tabs = [
    { key: 'receive' as const, label: `Konfirmasi Terima (${manifests.length})` },
    { key: 'courier' as const, label: `Serah ke Kurir (${kolis.length})` },
  ];

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <div className={clsx(card, 'p-5 pb-0 space-y-3')}>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Outbound</h1>
          <p className="text-xs text-slate-500 mt-1">
            Terima koli dari Packer, lalu serahkan ke kurir. Barang baru tercatat keluar saat diserahkan ke kurir.
          </p>
        </div>
        <div className="flex gap-2">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={clsx(
                'pb-2.5 px-3 text-xs font-semibold border-b-2',
                tab === t.key ? 'border-[#0A66C2] text-[#0A66C2]' : 'border-transparent text-slate-500'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <ActionNotice action="OUTBOUND" />

      {notice && (
        <p role="alert" className={clsx('text-xs font-medium', notice.ok ? 'text-emerald-700' : 'text-rose-700')}>
          {notice.text}{' '}
          {notice.courierManifestId && <PrintLink type="outbound-kurir" id={notice.courierManifestId} />}
        </p>
      )}

      {tab === 'receive' && (
        <>
          {manifests.length === 0 && <p className="text-xs text-slate-500">Tidak ada manifest yang menunggu konfirmasi.</p>}
          {manifests.map((m) => (
            <div key={m.id} className={clsx(card, 'p-4 space-y-2 text-xs')}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong className="font-mono">{m.manifestNumber}</strong>
                  <span className="text-slate-500">
                    {' '}· dari {m.handedOverBy.name} untuk {m.receivedByOutboundName ?? '-'}
                  </span>
                </span>
                <span className="flex items-center gap-3">
                  <PrintLink type="packer-outbound" id={m.id} />
                  <Button size="sm" disabled={busy || !canAct} onClick={() => send('/api/outbound-handover', 'PATCH', { manifestId: m.id })}>
                    Konfirmasi Diterima
                  </Button>
                </span>
              </div>
              <ul className="divide-y divide-slate-100 text-slate-800">
                {m.returnItems.map((i) => (
                  <li key={i.id} className="py-1.5">
                    <span className="font-mono">{i.packageCode} · {i.returnOrder.rmaNumber}</span> · {i.productName} · {qtyText(i)}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}

      {tab === 'courier' && (
        <fieldset disabled={!canAct} className="min-w-0 space-y-4">
          <div className={clsx(card, 'p-4 space-y-3')}>
            <form onSubmit={submitScan} className="flex gap-2">
              <input
                value={scan}
                onChange={(e) => setScan(e.target.value)}
                aria-label="Scan kode koli"
                placeholder="Scan / ketik kode koli lalu Enter"
                className={clsx(inputClass, 'w-72')}
              />
            </form>
            {kolis.length === 0 && <p className="text-xs text-slate-500">Belum ada koli di Outbound.</p>}
            {kolis.map((k) => (
              <label
                key={k.code}
                className={clsx('flex gap-3 rounded-md border border-slate-200 p-3 text-xs', k.blockReason && 'bg-slate-50')}
              >
                <input
                  type="checkbox"
                  disabled={Boolean(k.blockReason)}
                  checked={picked.includes(k.code) && !k.blockReason}
                  onChange={() => toggle(k.code)}
                />
                <div className="space-y-1">
                  <div>
                    <strong className="font-mono">{k.code}</strong>
                    <span className="text-slate-500"> · {k.weightKg ?? '-'} kg</span>
                    {k.blockReason && <span className="ml-2 font-semibold text-rose-700">{k.blockReason}</span>}
                  </div>
                  {k.items.map((i) => (
                    <div key={i.id} className="text-slate-700">
                      <span className="font-mono">{i.rmaNumber}</span> · {i.productName} · {qtyText(i)}
                      {i.type && ` · ${INSTRUCTION_TYPE_LABELS[i.type]} → ${i.destinationName ?? '-'}`}
                      {i.logisticsPartner && ` · ${i.logisticsPartner}`}
                    </div>
                  ))}
                </div>
              </label>
            ))}
            {kolis.some((k) => k.blockReason === 'Ada barang yang HOLD.') && (
              <Link href="/outbound-holds" className="text-xs font-semibold text-[#0A66C2]">Lihat Outbound Holds</Link>
            )}
          </div>

          {selected.length > 0 && (
            <form onSubmit={submit} className={clsx(card, 'p-4 space-y-3 text-xs')}>
              <strong className="text-slate-900">{selected.length} koli dipilih</strong>
              <div className="flex flex-wrap gap-2">
                <input required value={logistics} onChange={(e) => setLogistics(e.target.value)} aria-label="Logistik" placeholder="Logistik" className={inputClass} />
                <input required value={courierName} onChange={(e) => setCourierName(e.target.value)} aria-label="Nama kurir / penerima" placeholder="Nama kurir / penerima" className={inputClass} />
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                {rmas.map((r) => (
                  <label key={r.rmaNumber} className="flex flex-col gap-1 font-medium text-slate-600">
                    AWB {r.rmaNumber}{r.optional && ' (opsional)'}
                    <input
                      className={clsx(inputClass, r.fromRl && 'text-slate-500')}
                      readOnly={Boolean(r.fromRl)}
                      required={!r.fromRl && !r.optional}
                      value={r.fromRl ?? awbs[r.rmaNumber] ?? ''}
                      onChange={(e) => setAwbs((p) => ({ ...p, [r.rmaNumber]: e.target.value }))}
                    />
                  </label>
                ))}
              </div>
              <Button size="sm" type="submit" disabled={busy}>Serahkan ke Kurir</Button>
            </form>
          )}
        </fieldset>
      )}
    </div>
  );
}
