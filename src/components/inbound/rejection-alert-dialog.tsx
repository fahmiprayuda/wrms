'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { QC_RESOLUTION_LABELS, type RejectionAlert } from '@/lib/qc-rejection';
import { createScanDetector } from '@/lib/scan-detector';

const dateWib = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' });

const MESSAGES: Record<RejectionAlert['kind'], string> = {
  INVESTIGATING:
    'Kasusnya masih Investigasi. Paket ini tetap bisa diterima sebagai kedatangan yang sebenarnya, lalu Warehouse Lead menutup kasusnya.',
  FIRST_ARRIVAL: 'Kemungkinan ini kedatangan yang sebenarnya. Cocokkan nomor RMA di fisiknya sebelum diterima.',
  LOST: 'Barangnya pernah dinyatakan hilang. Cocokkan nomor RMA di fisiknya dan laporkan ke Warehouse Lead.',
};

/** Peringatan RMA yang punya kasus "Ditolak QC", sebelum koli diisi (Issue #83). */
export function RejectionAlertDialog({ rmaNumber, alert, onCancel, onContinue }: {
  rmaNumber: string;
  alert: RejectionAlert;
  onCancel: () => void;
  onContinue: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [detectScan] = useState(createScanDetector);
  const [scanBlocked, setScanBlocked] = useState(false);

  // showModal menahan ketikan scanner supaya tidak masuk ke form di belakangnya.
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      role="alertdialog"
      aria-labelledby="rejection-alert-title"
      aria-describedby="rejection-alert-detail"
      onKeyDownCapture={(e) => {
        if (detectScan(e.key, e.timeStamp, false) !== 'scan') return;
        // Enter dari scanner tidak boleh memilih tombol.
        e.preventDefault();
        setScanBlocked(true);
      }}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      className="m-auto w-full max-w-md rounded-lg bg-white border border-slate-200 shadow-xl overflow-hidden backdrop:bg-slate-900/50"
    >
      <div className="px-5 py-4 bg-amber-50 border-b border-amber-200 flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <h3 id="rejection-alert-title" className="text-sm font-bold text-slate-900">
          <span className="font-mono">{rmaNumber}</span> ada di &quot;Ditolak QC&quot;
        </h3>
      </div>
      <div className="p-5 space-y-3 text-xs text-slate-700">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
          <dt className="text-slate-500">Keterangan</dt>
          <dd className="font-semibold text-slate-900">
            {alert.resolution ? QC_RESOLUTION_LABELS[alert.resolution] : 'Masih Investigasi'}
            {alert.correctRmaNumber && <> · seharusnya <span className="font-mono">{alert.correctRmaNumber}</span></>}
          </dd>
          <dt className="text-slate-500">Diinput oleh</dt>
          <dd>{alert.inputByName}, {dateWib.format(new Date(alert.arrivedAt))}</dd>
          {alert.resolvedByName && (
            <>
              <dt className="text-slate-500">Diselesaikan oleh</dt>
              <dd>{alert.resolvedByName}</dd>
            </>
          )}
        </dl>
        <p id="rejection-alert-detail">{MESSAGES[alert.kind]}</p>
        {alert.blocked && (
          <p className="font-semibold text-rose-700">Belum bisa diterima sebelum diizinkan Warehouse Lead di tab &quot;Ditolak QC&quot;.</p>
        )}
        {scanBlocked && (
          <p role="alert" className="p-2.5 rounded border border-rose-200 bg-rose-50 font-semibold text-rose-700">
            Tutup dulu peringatan ini, lalu scan ulang.
          </p>
        )}
      </div>
      <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>{alert.blocked ? 'Tutup' : 'Batal'}</Button>
        {!alert.blocked && <Button type="button" onClick={onContinue}>Lanjut Terima</Button>}
      </div>
    </dialog>
  );
}
