const MIN_SCAN_LENGTH = 4;
/** Di kolom teks, hanya ketikan secepat scanner yang dianggap scan. */
const TEXT_FIELD_GAP_MS = 50;
/** Di luar kolom teks tidak ada alasan mengetik, jadi scanner lambat pun terdeteksi. */
const ELSEWHERE_GAP_MS = 1000;

export type ScanKeyResult = 'burst-start' | 'scan' | null;

/**
 * Mengenali barcode scanner dari urutan tombol: beberapa karakter beruntun yang diakhiri Enter.
 * `burst-start` menandai karakter pertama, supaya isi kolom sebelum scan bisa dikembalikan.
 */
export function createScanDetector() {
    let length = 0;
    let lastAt = 0;

    return (key: string, at: number, inTextField: boolean): ScanKeyResult => {
        const continues = length > 0 && at - lastAt <= (inTextField ? TEXT_FIELD_GAP_MS : ELSEWHERE_GAP_MS);
        if (key === 'Enter') {
            const isScan = continues && length >= MIN_SCAN_LENGTH;
            length = 0;
            return isScan ? 'scan' : null;
        }
        // Tombol seperti Shift dikirim scanner di antara huruf besar; bukan bagian dari kode.
        if (key.length !== 1) return null;
        length = continues ? length + 1 : 1;
        lastAt = at;
        return continues ? null : 'burst-start';
    };
}
