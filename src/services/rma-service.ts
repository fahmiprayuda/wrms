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
