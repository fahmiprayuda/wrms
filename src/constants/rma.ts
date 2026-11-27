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
};
