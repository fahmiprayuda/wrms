import { z } from 'zod';

// ─── Auth Validators ───

export const loginSchema = z.object({
  email: z
    .string()
    .min(1, 'Email wajib diisi.')
    .email('Format email tidak valid.'),
  password: z
    .string()
    .min(6, 'Password minimal 6 karakter.'),
});

export type LoginInput = z.infer<typeof loginSchema>;

// ─── Return Order / RMA Validators ───

export const createReturnOrderSchema = z.object({
  trackingNumber: z
    .string()
    .min(1, 'Nomor resi wajib diisi.')
    .max(100, 'Nomor resi maksimal 100 karakter.')
    .trim(),
  courierName: z
    .string()
    .min(1, 'Nama kurir wajib diisi.')
    .max(50, 'Nama kurir maksimal 50 karakter.')
    .trim(),
  senderName: z
    .string()
    .min(1, 'Nama pengirim wajib diisi.')
    .max(100, 'Nama pengirim maksimal 100 karakter.')
    .trim(),
  senderContact: z
    .string()
    .max(50, 'Kontak pengirim maksimal 50 karakter.')
    .optional()
    .default(''),
  notes: z
    .string()
    .max(500, 'Catatan maksimal 500 karakter.')
    .optional()
    .default(''),
});

export type CreateReturnOrderInput = z.infer<typeof createReturnOrderSchema>;

// ─── Return Item Validators ───

const ownershipTypeEnum = z.enum(['FIRST_PARTY', 'MERCHANT', 'FBB']);

export const createReturnItemSchema = z.object({
  sku: z
    .string()
    .min(1, 'SKU wajib diisi.')
    .max(50, 'SKU maksimal 50 karakter.')
    .trim()
    .regex(/^[A-Za-z0-9\-_]+$/, 'SKU hanya boleh alfanumerik, dash, dan underscore.'),
  productName: z
    .string()
    .min(1, 'Nama produk wajib diisi.')
    .max(200, 'Nama produk maksimal 200 karakter.')
    .trim(),
  quantity: z
    .number()
    .int('Quantity harus bilangan bulat.')
    .min(1, 'Quantity minimal 1.')
    .max(9999, 'Quantity maksimal 9999.'),
  ownershipType: ownershipTypeEnum,
  merchantName: z
    .string()
    .max(100, 'Nama merchant maksimal 100 karakter.')
    .optional()
    .nullable(),
  conditionNotes: z
    .string()
    .max(500, 'Catatan kondisi maksimal 500 karakter.')
    .optional()
    .default(''),
}).refine(
  (data) => {
    // Jika tipe 3P atau FBB, merchantName wajib diisi
    if (data.ownershipType !== 'FIRST_PARTY') {
      return !!data.merchantName && data.merchantName.trim().length > 0;
    }
    return true;
  },
  {
    message: 'Nama merchant wajib diisi untuk barang tipe 3P (Merchant) dan FBB.',
    path: ['merchantName'],
  }
);

export type CreateReturnItemInput = z.infer<typeof createReturnItemSchema>;

// ─── Inspection Validators ───

const inspectionGradeEnum = z.enum(['GRADE_A', 'GRADE_B', 'GRADE_C', 'GRADE_D']);

export const createInspectionSchema = z.object({
  returnItemId: z
    .string()
    .min(1, 'Return item ID wajib diisi.'),
  shipmentId: z
    .string()
    .optional()
    .nullable(),
  grade: inspectionGradeEnum.optional().default('GRADE_A'),
  qcCategoryCode: z.string().trim().max(40).optional().nullable(),
  qcCategoryLabel: z.string().trim().max(80).optional().nullable(),
  qcActionCode: z.string().trim().max(40).optional().nullable(),
  qcActionLabel: z.string().trim().max(80).optional().nullable(),
  physicalCondition: z
    .string()
    .trim()
    .min(1, 'Deskripsi kondisi fisik wajib diisi.')
    .max(500, 'Deskripsi kondisi fisik maksimal 500 karakter.'),
  sealIntact: z.boolean(),
  matchesDescription: z.boolean(),
  photoUrls: z
    .array(
      z
        .string()
        .trim()
        .regex(/^(\/uploads\/|https?:\/\/)/, 'Format URL foto tidak valid.')
    )
    .max(10, 'Maksimal 10 foto.')
    .optional()
    .default([]),
  notes: z
    .string()
    .max(500, 'Catatan inspeksi maksimal 500 karakter.')
    .optional()
    .default(''),
});

export type CreateInspectionInput = z.infer<typeof createInspectionSchema>;

// ─── Disposition Execution Validators ───

export const dispositionTypeEnum = z.enum([
  'RESTOCK',
  'CLEARANCE_SALE',
  'RETURN_TO_MERCHANT',
  'RETURN_TO_CUSTOMER',
  'QUARANTINE',
  'SCRAP',
]);

export const createDispositionSchema = z.object({
  returnItemId: z
    .string()
    .trim()
    .min(1, 'Return item ID wajib diisi.'),
  actionType: dispositionTypeEnum,
  destinationBinId: z
    .string()
    .trim()
    .min(1, 'Bin tujuan wajib dipilih.'),
  merchantDispatchTrackingNumber: z
    .string()
    .trim()
    .max(100, 'Nomor resi pengembalian maksimal 100 karakter.')
    .optional()
    .nullable(),
  notes: z
    .string()
    .trim()
    .max(500, 'Catatan disposisi maksimal 500 karakter.')
    .optional()
    .default(''),
});

export type CreateDispositionInput = z.infer<typeof createDispositionSchema>;
