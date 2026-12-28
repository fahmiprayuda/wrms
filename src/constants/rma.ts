import { wibDateStamp } from '@/lib/wib';

/** Isi `senderName` bila RMA tidak ada di Master Data, jadi bukan nama customer sebenarnya. */
export const UNKNOWN_SENDER = 'Customer Retur';

/**
 * RMA Number Generator
 * Format: RMA-YYYYMMDD-XXXXX (e.g., RMA-20261124-00042)
 */
export function generateRmaNumber(sequence: number): string {
  const now = new Date();
  const dateStr = wibDateStamp(now);
  const seqStr = String(sequence).padStart(5, '0');
  return `RMA-${dateStr}-${seqStr}`;
}

/**
 * Bin Code Generator
 * Format: BIN-{TYPE_SHORT}-{NUMBER} (e.g., BIN-IB-001)
 */
export const BIN_TYPE_PREFIXES: Record<string, string> = {
  INBOUND_STAGING: 'IB',
  QC_AREA: 'QC',
  RESTOCK: 'RS',
  CLEARANCE: 'CL',
  QUARANTINE: 'QR',
  SCRAP: 'SC',
  MERCHANT_RETURN: 'MR',
  OUTBOUND_STAGING: 'OS',
  NOT_MATCH: 'NOM',
  KEEP_LOG: 'LOG',
  KEEP_WH: 'WH',
  KEEP_PO: 'KPO',
  BKP: 'BKP',
  MP_INTERNATIONAL: 'MPI',
};

/**
 * Generate kode bin storage dari koordinat Zona-Rak-Level (ADR-017).
 * Format: {PREFIX}-{zona}-{rak}-{level}, masing-masing 2 digit zero-padded.
 * Contoh: generateStorageBinCode('NOT_MATCH', 1, 2, 3) -> "NOM-01-02-03"
 */
export function generateStorageBinCode(binType: string, zone: number, rack: number, level: number): string {
  const prefix = BIN_TYPE_PREFIXES[binType] || 'XX';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${prefix}-${pad(zone)}-${pad(rack)}-${pad(level)}`;
}

/**
 * Disposition actions yang butuh proses Packer (ship-out ke pihak luar gudang).
 * Dipakai bersama oleh DispositionExecutionService, PackerService, dan UI.
 */
export const SHIP_OUT_DISPOSITION_TYPES = ['RETURN_TO_MERCHANT', 'RETURN_TO_CUSTOMER'] as const;

export function isShipOutDisposition(actionType: string): actionType is ShipOutDispositionType {
  return (SHIP_OUT_DISPOSITION_TYPES as readonly string[]).includes(actionType);
}

/**
 * Action hasil QC yang berarti SHIP-OUT (barang keluar gudang, jalur QC -> Packer -> Outbound).
 * Keputusan ini diambil di QC, BUKAN di Stock Control. Action QC lain (Kembali ke Gudang,
 * Service Center, Claim Logistik, Destroy, dst.) tetap lewat jalur QC -> SC.
 *
 * Kunci = `qcActionCode` (QcConfigOption.code, optionType ACTION).
 */
export const SHIP_OUT_QC_ACTION_TO_DISPOSITION = {
  RETURN_TO_MP: 'RETURN_TO_MERCHANT',
  RETURN_TO_CUSTOMER: 'RETURN_TO_CUSTOMER',
} as const;

export type ShipOutDispositionType =
  (typeof SHIP_OUT_QC_ACTION_TO_DISPOSITION)[keyof typeof SHIP_OUT_QC_ACTION_TO_DISPOSITION];

/**
 * Terjemahkan Action QC menjadi DispositionType ship-out.
 * Return null kalau Action tersebut BUKAN ship-out (berarti lanjut ke jalur SC).
 */
export function resolveShipOutDispositionFromQcAction(
  qcActionCode: string | null | undefined
): ShipOutDispositionType | null {
  if (!qcActionCode) return null;
  const key = qcActionCode.trim().toUpperCase();
  return (
    (SHIP_OUT_QC_ACTION_TO_DISPOSITION as Record<string, ShipOutDispositionType>)[key] ?? null
  );
}

/**
 * Kunci internal satu box hasil packing. Tidak ditampilkan: petugas mengenali box dari No RMA isinya (Issue #119).
 * Format: PKG-XXXXXXXX (8 digit random alfanumerik, uppercase)
 */
export function generatePackageCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return `PKG-${code}`;
}

/**
 * Manifest Number Generator (generik, dipakai Packer & Outbound handover manifest)
 * Format: {PREFIX}-MNF-YYYYMMDD-XXXX
 */
export function generateHandoverManifestNumber(prefix: string, countToday: number): string {
  const now = new Date();
  const dateStr = wibDateStamp(now);
  const seqStr = String(countToday + 1).padStart(4, '0');
  return `${prefix}-MNF-${dateStr}-${seqStr}`;
}

/** Jenis kedatangan yang berarti barang yang sudah keluar masuk lagi. */
export const COMEBACK_SHIPMENT_TYPES: readonly string[] = ['RETURN_FROM_SC', 'RETURN_FROM_MP', 'EXCHANGE_REPLACEMENT'];
