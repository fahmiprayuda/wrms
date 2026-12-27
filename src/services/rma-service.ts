import { RmaStatus, VALID_RMA_TRANSITIONS } from '@/types/domain';
import type { InspectionGrade, ItemOwnership } from '@/types/domain';
import {
  getDispositionStrategy,
  type DispositionResult,
} from './strategies/disposition-strategy';

/**
 * RMA State Machine Service (ADR-002)
 *
 * Menjaga integritas transisi status RMA.
 * Ini adalah "gerbang keamanan" yang memastikan status tidak
 * bisa loncat sembarangan (misal: langsung dari RECEIVED ke SETTLED).
 */
export class RmaStateMachine {
  /**
   * Validasi apakah transisi status diperbolehkan.
   * @throws Error jika transisi ilegal
   */
  static validateTransition(currentStatus: RmaStatus, targetStatus: RmaStatus): void {
    const allowedTargets = VALID_RMA_TRANSITIONS[currentStatus];

    if (!allowedTargets || allowedTargets.length === 0) {
      throw new Error(
        `Status "${currentStatus}" sudah final dan tidak bisa diubah lagi.`
      );
    }

    if (!allowedTargets.includes(targetStatus)) {
      throw new Error(
        `Transisi ilegal: "${currentStatus}" → "${targetStatus}". ` +
        `Status yang diizinkan: [${allowedTargets.join(', ')}].`
      );
    }
  }

  /**
   * Status RMA setelah paketnya ditolak QC saat serah terima (Issue #83). Satu-satunya jalur mundur:
   * hanya untuk RMA yang belum dinilai dan tidak punya kedatangan lain di QC. Selain itu status tetap.
   */
  static statusAfterQcRejection(
    currentStatus: RmaStatus,
    { inspected, hasOtherArrivalAtQc }: { inspected: boolean; hasOtherArrivalAtQc: boolean }
  ): RmaStatus {
    const canStepBack = currentStatus === RmaStatus.UNBOXED || currentStatus === RmaStatus.UNDER_INSPECTION;
    return canStepBack && !inspected && !hasOtherArrivalAtQc ? RmaStatus.RECEIVED : currentStatus;
  }

  /**
   * Status RMA setelah hasil QC baru disimpan (Issue #109). Satu-satunya jalur keluar dari SETTLED: barangnya
   * diproses lagi, jadi RMA terbuka sampai selesai. Tanpa QC ulang atau kedatangan paket, status final tetap ditolak.
   */
  static statusAfterInspection(
    currentStatus: RmaStatus,
    { isReQc, hasArrival, underInvestigation }: { isReQc: boolean; hasArrival: boolean; underInvestigation: boolean }
  ): RmaStatus {
    switch (currentStatus) {
      case RmaStatus.RECEIVED:
      case RmaStatus.UNBOXED:
      case RmaStatus.UNDER_INSPECTION:
      case RmaStatus.GRADED:
        return RmaStatus.GRADED;
      case RmaStatus.DISPOSITION_PENDING:
        if (isReQc) return RmaStatus.GRADED;
        // Barang lain di RMA ini sudah disimpan, jadi statusnya tetap.
        if (hasArrival || underInvestigation) return currentStatus;
        break;
      case RmaStatus.SETTLED:
        if (isReQc || hasArrival) return RmaStatus.GRADED;
        break;
    }
    this.validateTransition(currentStatus, RmaStatus.GRADED);
    return RmaStatus.GRADED;
  }

  /**
   * Boleh menjadi SETTLED. RMA yang belum dinilai hanya boleh bila semua barangnya dinyatakan hilang (Issue #85).
   */
  static canSettle(currentStatus: RmaStatus, allLost: boolean): boolean {
    if (currentStatus === RmaStatus.GRADED || currentStatus === RmaStatus.DISPOSITION_PENDING) return true;
    return currentStatus === RmaStatus.UNDER_INSPECTION && allLost;
  }

  /**
   * Cek apakah transisi valid tanpa throw error.
   */
  static canTransition(currentStatus: RmaStatus, targetStatus: RmaStatus): boolean {
    const allowedTargets = VALID_RMA_TRANSITIONS[currentStatus];
    return !!allowedTargets && allowedTargets.includes(targetStatus);
  }

  /**
   * Ambil semua status yang bisa dituju dari status saat ini.
   */
  static getNextStatuses(currentStatus: RmaStatus): RmaStatus[] {
    return VALID_RMA_TRANSITIONS[currentStatus] ?? [];
  }
}

/**
 * Disposition Service
 *
 * Menentukan aksi lanjutan setelah barang di-grade,
 * berdasarkan tipe kepemilikan (1P / 3P / FBB) menggunakan Strategy Pattern (ADR-001).
 */
export class DispositionService {
  /**
   * Tentukan disposisi berdasarkan ownership type dan grade inspeksi.
   */
  static determine(
    ownershipType: ItemOwnership,
    grade: InspectionGrade
  ): DispositionResult {
    const strategy = getDispositionStrategy(ownershipType);
    return strategy.determine(grade);
  }
}
