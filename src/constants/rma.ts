/**
 * RMA Number Generator
 * Format: RMA-YYYYMMDD-XXXXX (e.g., RMA-20261124-00042)
 */
export function generateRmaNumber(sequence: number): string {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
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
};

/**
 * Disposition actions yang butuh proses Packer (ship-out ke pihak luar gudang).
 * Dipakai bersama oleh DispositionExecutionService, PackerService, dan UI.
 */
export const SHIP_OUT_DISPOSITION_TYPES = ['RETURN_TO_MERCHANT', 'RETURN_TO_CUSTOMER'] as const;

export function isShipOutDisposition(actionType: string): boolean {
  return (SHIP_OUT_DISPOSITION_TYPES as readonly string[]).includes(actionType);
}

/**
 * Package Code Generator (hasil packing)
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
  const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
  const seqStr = String(countToday + 1).padStart(4, '0');
  return `${prefix}-MNF-${dateStr}-${seqStr}`;
}
