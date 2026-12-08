import React from 'react';
import { RlScheduleService } from '@/services/rl-schedule-service';
import { RlScheduleClientView } from '@/components/rl-schedule/rl-schedule-client-view';

export const metadata = {
    title: 'Jadwal RL — WRMS',
    description: 'Dashboard penjadwalan pengeluaran barang oleh tim Reverse Logistics',
};

export const dynamic = 'force-dynamic';

export default async function RlSchedulePage() {
    const schedules = await RlScheduleService.getScheduleBoard();

    return <RlScheduleClientView initialSchedules={schedules as any} />;
}
