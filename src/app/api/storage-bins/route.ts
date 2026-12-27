import { errorMessage } from '@/lib/error-message';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { StorageBinService } from '@/services/storage-bin-service';

export async function GET(req: NextRequest) {
    const session = await auth();
    if (!session?.user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        const { searchParams } = new URL(req.url);
        const binType = searchParams.get('binType') || undefined;
        const data = await StorageBinService.getAllBins(binType);
        return NextResponse.json({ data });
    } catch (error) {
        console.error('Error fetching storage bins:', error);
        return NextResponse.json({ error: errorMessage(error, 'Gagal mengambil daftar bin.') }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    const session = await auth();
    if (!session?.user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (session.user.role !== 'SUPER_ADMIN') {
        return NextResponse.json(
            { error: 'Akses ditolak. Hanya Super Admin yang dapat menambah bin storage.' },
            { status: 403 }
        );
    }

    try {
        const body = await req.json();
        const bin = await StorageBinService.createStorageBin(body);
        return NextResponse.json(
            { message: `Bin "${bin.code}" berhasil dibuat.`, data: bin },
            { status: 201 }
        );
    } catch (error) {
        console.error('Error creating storage bin:', error);
        return NextResponse.json({ error: errorMessage(error, 'Gagal membuat bin storage.') }, { status: 400 });
    }
}

export async function DELETE(req: NextRequest) {
    const session = await auth();
    if (!session?.user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (session.user.role !== 'SUPER_ADMIN') {
        return NextResponse.json(
            { error: 'Akses ditolak. Hanya Super Admin yang dapat menghapus bin storage.' },
            { status: 403 }
        );
    }

    try {
        const { searchParams } = new URL(req.url);
        const binId = searchParams.get('binId');
        if (!binId) {
            return NextResponse.json({ error: 'Parameter binId wajib diisi.' }, { status: 400 });
        }
        await StorageBinService.deleteBin(binId);
        return NextResponse.json({ message: 'Bin berhasil dihapus.' });
    } catch (error) {
        console.error('Error deleting storage bin:', error);
        return NextResponse.json({ error: errorMessage(error, 'Gagal menghapus bin.') }, { status: 400 });
    }
}
