import type { InspectionGrade, DispositionType, ItemOwnership } from '@/types/domain';

/**
 * DispositionResult — Output dari Strategy Pattern
 * Menentukan aksi lanjutan setelah barang di-grade oleh QC Inspector.
 */
export interface DispositionResult {
  actionType: DispositionType;
  targetBinType: string;
  requiresMerchantNotification: boolean;
  notes: string;
}

/**
 * DispositionStrategy Interface (Strategy Pattern — ADR-001)
 *
 * Setiap tipe kepemilikan barang (1P, 3P, FBB) punya aturan disposisi
 * yang berbeda. Interface ini memastikan kita gak pake if-else raksasa.
 */
export interface DispositionStrategy {
  readonly ownershipType: ItemOwnership;
  determine(grade: InspectionGrade): DispositionResult;
}

/**
 * 1P (First Party) — Barang milik gudang sendiri
 */
export class FirstPartyDispositionStrategy implements DispositionStrategy {
  readonly ownershipType = 'FIRST_PARTY' as const;

  determine(grade: InspectionGrade): DispositionResult {
    const mapping: Record<InspectionGrade, DispositionResult> = {
      GRADE_A: {
        actionType: 'RESTOCK',
        targetBinType: 'RESTOCK',
        requiresMerchantNotification: false,
        notes: 'Barang 1P Grade A — langsung restock ke bin utama.',
      },
      GRADE_B: {
        actionType: 'CLEARANCE_SALE',
        targetBinType: 'CLEARANCE',
        requiresMerchantNotification: false,
        notes: 'Barang 1P Grade B — masuk clearance / bazaar.',
      },
      GRADE_C: {
        actionType: 'QUARANTINE',
        targetBinType: 'QUARANTINE',
        requiresMerchantNotification: false,
        notes: 'Barang 1P Grade C — karantina, eskalasi ke procurement untuk claim vendor.',
      },
      GRADE_D: {
        actionType: 'SCRAP',
        targetBinType: 'SCRAP',
        requiresMerchantNotification: false,
        notes: 'Barang 1P Grade D — disposal / pemusnahan.',
      },
    };
    return mapping[grade];
  }
}

/**
 * 3P (Pure Merchant) — Barang milik seller, gudang cuma transit
 */
export class MerchantDispositionStrategy implements DispositionStrategy {
  readonly ownershipType = 'MERCHANT' as const;

  determine(grade: InspectionGrade): DispositionResult {
    const mapping: Record<InspectionGrade, DispositionResult> = {
      GRADE_A: {
        actionType: 'RETURN_TO_MERCHANT',
        targetBinType: 'OUTBOUND_STAGING',
        requiresMerchantNotification: true,
        notes: 'Barang 3P Grade A — return ke merchant via kurir mitra.',
      },
      GRADE_B: {
        actionType: 'RETURN_TO_MERCHANT',
        targetBinType: 'OUTBOUND_STAGING',
        requiresMerchantNotification: true,
        notes: 'Barang 3P Grade B — return ke merchant, merchant handle refurbish.',
      },
      GRADE_C: {
        actionType: 'RETURN_TO_MERCHANT',
        targetBinType: 'OUTBOUND_STAGING',
        requiresMerchantNotification: true,
        notes: 'Barang 3P Grade C — return ke merchant dengan catatan kerusakan.',
      },
      GRADE_D: {
        actionType: 'QUARANTINE',
        targetBinType: 'QUARANTINE',
        requiresMerchantNotification: true,
        notes: 'Barang 3P Grade D — karantina, perlu dispute resolution dengan merchant.',
      },
    };
    return mapping[grade];
  }
}

/**
 * FBB (Fulfillment by Platform / Consignment) — Barang milik seller, dititipkan di gudang
 */
export class FbbDispositionStrategy implements DispositionStrategy {
  readonly ownershipType = 'FBB' as const;

  determine(grade: InspectionGrade): DispositionResult {
    const mapping: Record<InspectionGrade, DispositionResult> = {
      GRADE_A: {
        actionType: 'RESTOCK',
        targetBinType: 'RESTOCK',
        requiresMerchantNotification: true,
        notes: 'Barang FBB Grade A — restock ke merchant dedicated bin.',
      },
      GRADE_B: {
        actionType: 'CLEARANCE_SALE',
        targetBinType: 'CLEARANCE',
        requiresMerchantNotification: true,
        notes: 'Barang FBB Grade B — masuk clearance, notifikasi merchant.',
      },
      GRADE_C: {
        actionType: 'QUARANTINE',
        targetBinType: 'QUARANTINE',
        requiresMerchantNotification: true,
        notes: 'Barang FBB Grade C — karantina, menunggu instruksi merchant untuk bulk pull-out.',
      },
      GRADE_D: {
        actionType: 'SCRAP',
        targetBinType: 'SCRAP',
        requiresMerchantNotification: true,
        notes: 'Barang FBB Grade D — disposal, merchant harus acknowledge / tandatangan pemusnahan.',
      },
    };
    return mapping[grade];
  }
}

/**
 * Factory function — biar gak perlu manual instantiate
 */
export function getDispositionStrategy(ownershipType: ItemOwnership): DispositionStrategy {
  const strategies: Record<ItemOwnership, DispositionStrategy> = {
    FIRST_PARTY: new FirstPartyDispositionStrategy(),
    MERCHANT: new MerchantDispositionStrategy(),
    FBB: new FbbDispositionStrategy(),
  };

  const strategy = strategies[ownershipType];
  if (!strategy) {
    throw new Error(`No disposition strategy found for ownership type: ${ownershipType}`);
  }
  return strategy;
}
