/**
 * WRMS Domain Types
 * Shared TypeScript types mirroring Prisma enums and domain concepts.
 */

// ─── TradeType (Istilah Bisnis) ───
export const TradeType = {
  TD: 'TD',
  TC: 'TC',
  CC: 'CC',
} as const;
export type TradeType = (typeof TradeType)[keyof typeof TradeType];

export const TRADE_TYPE_LABELS: Record<
  TradeType,
  { code: string; label: string; desc: string }
> = {
  TD: {
    code: 'TD',
    label: 'Trade Discount (1P)',
    desc: 'Beli Putus / Stok Gudang Sendiri',
  },
  TC: {
    code: 'TC',
    label: 'Trade Consignment (FBB)',
    desc: 'Konsinyasi / Barang Seller Dititip di Gudang',
  },
  CC: {
    code: 'CC',
    label: 'Commission (3P)',
    desc: 'Pure Merchant Marketplace (Drop-ship dari Seller)',
  },
};

// ─── Enums (mirror Prisma enums for client-side usage) ───

export const UserRole = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  WAREHOUSE_LEAD: 'WAREHOUSE_LEAD',
  QC_INSPECTOR: 'QC_INSPECTOR',
  OPERATOR: 'OPERATOR',
  REVERSE_LOGISTIC: 'REVERSE_LOGISTIC',
} as const;
export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export const ItemOwnership = {
  FIRST_PARTY: 'FIRST_PARTY',
  MERCHANT: 'MERCHANT',
  FBB: 'FBB',
} as const;
export type ItemOwnership = (typeof ItemOwnership)[keyof typeof ItemOwnership];

export const RmaStatus = {
  RECEIVED: 'RECEIVED',
  UNBOXED: 'UNBOXED',
  UNDER_INSPECTION: 'UNDER_INSPECTION',
  GRADED: 'GRADED',
  DISPOSITION_PENDING: 'DISPOSITION_PENDING',
  SETTLED: 'SETTLED',
  CANCELLED: 'CANCELLED',
} as const;
export type RmaStatus = (typeof RmaStatus)[keyof typeof RmaStatus];

export const InspectionGrade = {
  GRADE_A: 'GRADE_A',
  GRADE_B: 'GRADE_B',
  GRADE_C: 'GRADE_C',
  GRADE_D: 'GRADE_D',
} as const;
export type InspectionGrade = (typeof InspectionGrade)[keyof typeof InspectionGrade];

export const DispositionType = {
  RESTOCK: 'RESTOCK',
  CLEARANCE_SALE: 'CLEARANCE_SALE',
  RETURN_TO_MERCHANT: 'RETURN_TO_MERCHANT',
  RETURN_TO_CUSTOMER: 'RETURN_TO_CUSTOMER',
  QUARANTINE: 'QUARANTINE',
  SCRAP: 'SCRAP',
  STORED: 'STORED',
} as const;
export type DispositionType = (typeof DispositionType)[keyof typeof DispositionType];

export const BinType = {
  INBOUND_STAGING: 'INBOUND_STAGING',
  QC_AREA: 'QC_AREA',
  RESTOCK: 'RESTOCK',
  CLEARANCE: 'CLEARANCE',
  QUARANTINE: 'QUARANTINE',
  SCRAP: 'SCRAP',
  MERCHANT_RETURN: 'MERCHANT_RETURN',
  OUTBOUND_STAGING: 'OUTBOUND_STAGING',
  NOT_MATCH: 'NOT_MATCH',
  KEEP_LOG: 'KEEP_LOG',
  KEEP_WH: 'KEEP_WH',
  KEEP_PO: 'KEEP_PO',
  BKP: 'BKP',
  MP_INTERNATIONAL: 'MP_INTERNATIONAL',
} as const;
export type BinType = (typeof BinType)[keyof typeof BinType];

export const PackingStatus = {
  NOT_APPLICABLE: 'NOT_APPLICABLE',
  PENDING_PACKING: 'PENDING_PACKING',
  READY_TO_PACK: 'READY_TO_PACK',
  PACKED: 'PACKED',
  HANDED_TO_OUTBOUND: 'HANDED_TO_OUTBOUND',
} as const;
export type PackingStatus = (typeof PackingStatus)[keyof typeof PackingStatus];

// ─── State Machine: Valid RMA Status Transitions ───

export const VALID_RMA_TRANSITIONS: Record<RmaStatus, RmaStatus[]> = {
  RECEIVED: ['UNBOXED', 'CANCELLED'],
  UNBOXED: ['UNDER_INSPECTION', 'CANCELLED'],
  UNDER_INSPECTION: ['GRADED'],
  GRADED: ['DISPOSITION_PENDING'],
  DISPOSITION_PENDING: ['SETTLED'],
  SETTLED: [],
  CANCELLED: [],
};

// ─── Grade Descriptions (for UI display) ───

export const GRADE_LABELS: Record<
  InspectionGrade,
  { label: string; description: string; color: string }
> = {
  GRADE_A: { label: 'Grade A — Mulus', description: 'Segel utuh, kondisi sempurna, siap restock.', color: 'emerald' },
  GRADE_B: { label: 'Grade B — Minor Defect', description: 'Baret halus / dus penyok, fungsional 100%.', color: 'amber' },
  GRADE_C: { label: 'Grade C — Major Defect', description: 'Rusak signifikan / salah kirim seller.', color: 'orange' },
  GRADE_D: { label: 'Grade D — Scrap / Reject', description: 'Rusak total / palsu / barang terlarang.', color: 'red' },
};

// ─── Ownership Labels (Legacy support) ───

export const OWNERSHIP_LABELS: Record<ItemOwnership, { label: string; description: string }> = {
  FIRST_PARTY: { label: '1P (TD) — Gudang Sendiri', description: 'Barang milik dan distok langsung oleh perusahaan.' },
  MERCHANT: { label: '3P (CC) — Merchant Direct', description: 'Barang milik seller/toko, dikirim langsung oleh seller.' },
  FBB: { label: 'FBB (TC) — Titip Gudang', description: 'Barang milik seller, dititipkan di gudang.' },
};
