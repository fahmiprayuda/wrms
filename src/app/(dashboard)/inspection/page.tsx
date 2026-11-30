import React from 'react';
import { InspectionService } from '@/services/inspection-service';
import { InspectionClientView } from '@/components/inspection/inspection-client-view';

export const metadata = {
  title: 'QC Inspection & Grading — WRMS',
  description: 'Antrean pemeriksaan kualitas fisik barang retur di meja QC',
};

export const dynamic = 'force-dynamic';

export default async function InspectionPage() {
  const [orders, manifests] = await Promise.all([
    InspectionService.getInspectionQueue(),
    InspectionService.getIncomingQcManifests(),
  ]);
  return (
    <InspectionClientView
      initialOrders={orders as any}
      initialManifests={manifests as any}
    />
  );
}
