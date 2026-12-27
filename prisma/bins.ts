/** Daftar bin awal, dipakai `seed.ts` dan `seed-bins.ts`. */
import { BinType } from '@prisma/client';

export const BINS = [
  { code: 'BIN-IB-001', label: 'Inbound Staging Bay 1', binType: BinType.INBOUND_STAGING },
  { code: 'BIN-IB-002', label: 'Inbound Staging Bay 2', binType: BinType.INBOUND_STAGING },
  { code: 'BIN-QC-001', label: 'QC Workbench Station A', binType: BinType.QC_AREA },
  { code: 'BIN-QC-002', label: 'QC Workbench Station B', binType: BinType.QC_AREA },
  { code: 'BIN-RS-001', label: 'Main Restock Aisle 01', binType: BinType.RESTOCK },
  { code: 'BIN-RS-002', label: 'Main Restock Aisle 02', binType: BinType.RESTOCK },
  { code: 'BIN-CL-001', label: 'Clearance & Bazaar Rack', binType: BinType.CLEARANCE },
  { code: 'BIN-QR-001', label: 'Quarantine Dispute Cage', binType: BinType.QUARANTINE },
  { code: 'BIN-SC-001', label: 'Scrap & Disposal Bin', binType: BinType.SCRAP },
  { code: 'BIN-MR-001', label: 'Merchant Return Dispatch Bay', binType: BinType.MERCHANT_RETURN },
  { code: 'BIN-OS-001', label: 'Outbound Packing Staging', binType: BinType.OUTBOUND_STAGING },
  // Bin per kategori QC, format kode mengikuti Storage Config (PREFIX-zona-rak-level).
  { code: 'NOM-01-01-01', label: 'Not Match Rack', binType: BinType.NOT_MATCH, zone: 1, rack: 1, level: 1 },
  { code: 'LOG-01-01-01', label: 'Keep Log Rack', binType: BinType.KEEP_LOG, zone: 1, rack: 1, level: 1 },
  { code: 'WH-01-01-01', label: 'Keep WH Rack', binType: BinType.KEEP_WH, zone: 1, rack: 1, level: 1 },
  { code: 'KPO-01-01-01', label: 'Keep PO Rack', binType: BinType.KEEP_PO, zone: 1, rack: 1, level: 1 },
  { code: 'BKP-01-01-01', label: 'BKP Rack', binType: BinType.BKP, zone: 1, rack: 1, level: 1 },
  { code: 'MPI-01-01-01', label: 'MP International Rack', binType: BinType.MP_INTERNATIONAL, zone: 1, rack: 1, level: 1 },
];
