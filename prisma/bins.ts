/** Daftar bin awal, dipakai `seed.ts` dan `seed-bins.ts`. */
import { BinType } from '@prisma/client';

export const BINS = [
  { code: 'BIN-IB-001', label: 'Inbound Staging Bay 1', binType: BinType.INBOUND_STAGING, capacity: 50 },
  { code: 'BIN-IB-002', label: 'Inbound Staging Bay 2', binType: BinType.INBOUND_STAGING, capacity: 50 },
  { code: 'BIN-QC-001', label: 'QC Workbench Station A', binType: BinType.QC_AREA, capacity: 20 },
  { code: 'BIN-QC-002', label: 'QC Workbench Station B', binType: BinType.QC_AREA, capacity: 20 },
  { code: 'BIN-RS-001', label: 'Main Restock Aisle 01', binType: BinType.RESTOCK, capacity: 100 },
  { code: 'BIN-RS-002', label: 'Main Restock Aisle 02', binType: BinType.RESTOCK, capacity: 100 },
  { code: 'BIN-CL-001', label: 'Clearance & Bazaar Rack', binType: BinType.CLEARANCE, capacity: 60 },
  { code: 'BIN-QR-001', label: 'Quarantine Dispute Cage', binType: BinType.QUARANTINE, capacity: 30 },
  { code: 'BIN-SC-001', label: 'Scrap & Disposal Bin', binType: BinType.SCRAP, capacity: 40 },
  { code: 'BIN-MR-001', label: 'Merchant Return Dispatch Bay', binType: BinType.MERCHANT_RETURN, capacity: 50 },
  { code: 'BIN-OS-001', label: 'Outbound Packing Staging', binType: BinType.OUTBOUND_STAGING, capacity: 80 },
  // Bin per kategori QC, format kode mengikuti Storage Config (PREFIX-zona-rak-level).
  { code: 'NOM-01-01-01', label: 'Not Match Rack', binType: BinType.NOT_MATCH, capacity: 50, zone: 1, rack: 1, level: 1 },
  { code: 'LOG-01-01-01', label: 'Keep Log Rack', binType: BinType.KEEP_LOG, capacity: 50, zone: 1, rack: 1, level: 1 },
  { code: 'WH-01-01-01', label: 'Keep WH Rack', binType: BinType.KEEP_WH, capacity: 50, zone: 1, rack: 1, level: 1 },
  { code: 'PO-01-01-01', label: 'Keep PO Rack', binType: BinType.KEEP_PO, capacity: 50, zone: 1, rack: 1, level: 1 },
  { code: 'BKP-01-01-01', label: 'BKP Rack', binType: BinType.BKP, capacity: 50, zone: 1, rack: 1, level: 1 },
  { code: 'MPI-01-01-01', label: 'MP International Rack', binType: BinType.MP_INTERNATIONAL, capacity: 50, zone: 1, rack: 1, level: 1 },
];
