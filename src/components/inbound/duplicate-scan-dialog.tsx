'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { koliLabel } from '@/constants/koli';
import { Button } from '@/components/ui/button';
import { createScanDetector } from '@/lib/scan-detector';

export interface DuplicateScan {
  rmaNumber: string;
  trackingNumber: string;
  koliCount: number;
}

/** Peringatan paket yang sudah ada di daftar sesi serah terima. */
export function DuplicateScanDialog({ duplicate, onClose }: { duplicate: DuplicateScan; onClose: () => void }) {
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
      aria-labelledby="duplicate-scan-title"
      aria-describedby="duplicate-scan-detail"
      onKeyDownCapture={(e) => {
        if (detectScan(e.key, e.timeStamp, false) !== 'scan') return;
        // Enter dari scanner tidak boleh menutup peringatan.
        e.preventDefault();
        setScanBlocked(true);
      }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-full max-w-sm rounded-lg bg-white border border-slate-200 shadow-xl overflow-hidden backdrop:bg-slate-900/50"
    >
      <div className="px-5 py-4 bg-amber-50 border-b border-amber-200 flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <h3 id="duplicate-scan-title" className="text-sm font-bold text-slate-900">
          RMA ini sudah di-scan
        </h3>
      </div>
      <div className="p-5 space-y-3 text-xs text-slate-700">
        <p id="duplicate-scan-detail">
          RMA <strong className="font-mono text-[#0A66C2]">{duplicate.rmaNumber}</strong> (AWB{' '}
          <span className="font-mono">{duplicate.trackingNumber}</span>, {koliLabel(duplicate.koliCount)}) sudah ada di daftar
          serah terima.
        </p>
        {scanBlocked && (
          <p role="alert" className="p-2.5 rounded border border-rose-200 bg-rose-50 font-semibold text-rose-700">
            Tutup dulu peringatan ini, lalu scan ulang.
          </p>
        )}
      </div>
      <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
        <Button type="button" onClick={onClose}>
          Mengerti
        </Button>
      </div>
    </dialog>
  );
}
