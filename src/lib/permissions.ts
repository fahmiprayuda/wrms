/** Siapa boleh melakukan aksi operasional (Issue #105) dan membuka halaman (Issue #111). Murni, dipakai API dan tampilan. */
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
    SC_BOX: { roles: INBOUND_AND_WAREHOUSE, label: 'membetulkan tanda satu box' },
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

const EVERYONE: UserRole[] = ['OPERATOR', 'QC_INSPECTOR', 'REVERSE_LOGISTIC', 'WAREHOUSE_LEAD', 'SUPER_ADMIN'];
const LEAD: UserRole[] = ['WAREHOUSE_LEAD', 'SUPER_ADMIN'];
const ADMIN: UserRole[] = ['SUPER_ADMIN'];

/** Halaman dashboard menurut bagian pertama alamatnya. Halaman turunan mengikuti induknya. */
const PAGES = {
    '/dashboard': { name: 'Dashboard Overview', roles: EVERYONE },
    '/tasks': { name: 'Task', roles: EVERYONE },
    '/daily-report': { name: 'Laporan Harian', roles: EVERYONE },
    '/inbound': { name: 'Inbound & RMA Scan', roles: ['OPERATOR', ...LEAD] },
    '/inbound-register': { name: 'Register Inbound', roles: ['OPERATOR', 'REVERSE_LOGISTIC', ...LEAD] },
    '/inspection': { name: 'QC & Inspection', roles: ['QC_INSPECTOR', ...LEAD] },
    '/qc-results': { name: 'QC Result', roles: ['QC_INSPECTOR', 'REVERSE_LOGISTIC', ...LEAD] },
    '/qc-handover': { name: 'QC Handover', roles: ['OPERATOR', 'QC_INSPECTOR', ...LEAD] },
    '/putaway': { name: 'Putaway', roles: ['OPERATOR', ...LEAD] },
    '/packer': { name: 'Packer', roles: ['OPERATOR', ...LEAD] },
    '/outbound': { name: 'Outbound', roles: ['OPERATOR', ...LEAD] },
    '/outbound-register': { name: 'Register Outbound', roles: ['OPERATOR', 'REVERSE_LOGISTIC', ...LEAD] },
    '/reverse-logistic': { name: 'Reverse Logistic', roles: ['REVERSE_LOGISTIC', ...LEAD] },
    '/sc-tickets': { name: 'Antrean Tiket SC', roles: ['OPERATOR', ...LEAD] },
    '/outbound-holds': { name: 'Outbound Holds', roles: ['OPERATOR', 'REVERSE_LOGISTIC', ...LEAD] },
    '/manifests': { name: 'Manifest History', roles: ['OPERATOR', 'QC_INSPECTOR', ...LEAD] },
    '/storage': { name: 'Storage', roles: EVERYONE },
    '/inventory': { name: 'Inventory Barang', roles: EVERYONE },
    '/rma': { name: 'Detail RMA', roles: EVERYONE },
    '/master-data': { name: 'Master Data RMA', roles: ADMIN },
    '/qc-settings': { name: 'QC Configuration', roles: ADMIN },
    '/storage-config': { name: 'Storage Config', roles: ADMIN },
    '/reports': { name: 'Audit Trail Logs', roles: LEAD },
} satisfies Record<string, { name: string; roles: UserRole[] }>;

export type PagePath = keyof typeof PAGES;
export const PAGE_PATHS = Object.keys(PAGES) as PagePath[];
export const pageName = (path: PagePath) => PAGES[path].name;

/** `href` boleh berisi halaman turunan dan query. Halaman yang tidak terdaftar selalu tertutup. */
export function canOpenPage(role: Role, href: string): boolean {
    const path = /^\/[^/?#]+/.exec(href)?.[0] ?? '';
    const roles: UserRole[] = Object.hasOwn(PAGES, path) ? PAGES[path as PagePath].roles : [];
    return Boolean(role && (roles as string[]).includes(role));
}

export const ROLE_NAMES: Record<UserRole, string> = {
    OPERATOR: 'Operator',
    QC_INSPECTOR: 'QC',
    REVERSE_LOGISTIC: 'Reverse Logistic',
    WAREHOUSE_LEAD: 'Warehouse Lead',
    SUPER_ADMIN: 'Super Admin',
};

export function pageDeniedMessage(path: PagePath): string {
    const roles: UserRole[] = PAGES[path].roles;
    const others = roles.filter((r) => r !== 'SUPER_ADMIN');
    const names = (others.length > 0 ? others : roles).map((r) => ROLE_NAMES[r]);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} atau ${names.at(-1)}` : names[0];
    return `Hanya ${list} yang bisa membuka halaman ${pageName(path)}.`;
}
