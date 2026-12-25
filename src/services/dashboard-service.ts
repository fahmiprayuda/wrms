/** Data dashboard harian (Issue #77). Hanya membaca. */
import { prisma } from '@/lib/prisma';
import { mergeQcProgress, summarizeFlow } from '@/lib/dashboard';
import { summarizeStorage } from '@/lib/storage';
import { startOfWibDay, todayInWib } from '@/lib/wib';
import { countedRows, InboundRegisterService } from '@/services/inbound-register-service';
import { InventoryService } from '@/services/inventory-service';
import { QcResultService } from '@/services/qc-result-service';
import { StorageService } from '@/services/storage-service';

export class DashboardService {
    static async getDaily(now: Date = new Date()) {
        const today = todayInWib(now);
        const [register, flowItems, inspectors, qcResults, bins] = await Promise.all([
            InboundRegisterService.getByRange({ from: today, to: today }),
            InventoryService.getFlowItems(),
            prisma.user.findMany({ where: { role: 'QC_INSPECTOR', isActive: true }, select: { id: true, name: true, lastSeenAt: true } }),
            QcResultService.countByInspector(today, today),
            StorageService.getBins(),
        ]);

        const arrivals = countedRows(register);
        return {
            today,
            arrivals: {
                rma: new Set(arrivals.map((a) => a.rmaNumber)).size,
                koli: arrivals.reduce((n, a) => n + a.koli, 0),
            },
            flow: summarizeFlow(flowItems, startOfWibDay(now)),
            qcProgress: mergeQcProgress(inspectors, qcResults, now),
            storage: summarizeStorage(bins),
        };
    }
}
