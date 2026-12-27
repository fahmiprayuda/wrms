/** Siapa boleh melakukan aksi operasional (Issue #105). Murni, dipakai API dan tampilan. */
import type { UserRole } from '@/types/domain';

type Role = string | null | undefined;

const INBOUND_AND_WAREHOUSE: UserRole[] = ['OPERATOR', 'WAREHOUSE_LEAD', 'SUPER_ADMIN'];
const QC: UserRole[] = ['QC_INSPECTOR', 'WAREHOUSE_LEAD', 'SUPER_ADMIN'];

const RULES = {
    COURIER_RECEIPT: { roles: INBOUND_AND_WAREHOUSE, label: 'menerima paket dari kurir' },
    HANDOVER_TO_QC: { roles: INBOUND_AND_WAREHOUSE, label: 'menyerahkan paket ke QC' },
    QC_PHOTO: { roles: QC, label: 'mengunggah foto QC' },
    HANDOVER_TO_SC: { roles: QC, label: 'menyerahkan barang ke Stock Control' },
    HANDOVER_TO_PACKER: { roles: QC, label: 'menyerahkan barang ke Packer' },
    SC_CHECKLIST: { roles: INBOUND_AND_WAREHOUSE, label: 'mengerjakan checklist dan selisih SC' },
    PUTAWAY: { roles: INBOUND_AND_WAREHOUSE, label: 'melakukan putaway' },
    PACKER: { roles: INBOUND_AND_WAREHOUSE, label: 'mengerjakan proses Packer' },
    OUTBOUND: { roles: INBOUND_AND_WAREHOUSE, label: 'mengerjakan proses Outbound' },
} as const;

export type OperationalAction = keyof typeof RULES;

export const canPerform = (role: Role, action: OperationalAction) =>
    Boolean(role && (RULES[action].roles as string[]).includes(role));

/** Super Admin tidak disebut karena hanya pengganti, bukan orang yang dicari petugas di lapangan. */
export const deniedMessage = (action: OperationalAction) =>
    `Hanya ${RULES[action].roles === QC ? 'QC' : 'Operator'} atau Warehouse Lead yang bisa ${RULES[action].label}.`;

/** Penerima serah terima di Stock Control, Packer, dan Outbound. Belum ada peran khusus untuk ketiganya. */
export const WAREHOUSE_RECEIVER_ROLES: UserRole[] = ['OPERATOR', 'WAREHOUSE_LEAD'];
export const canReceiveInWarehouse = (role: Role) => Boolean(role && (WAREHOUSE_RECEIVER_ROLES as string[]).includes(role));
