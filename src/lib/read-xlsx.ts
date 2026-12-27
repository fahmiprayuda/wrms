import readXlsxFile from 'read-excel-file/node';

/** Baris sheet pertama. File yang rusak adalah kesalahan input, jadi pesannya ditulis untuk user. */
export async function readFirstSheet(file: File): Promise<unknown[][]> {
  const buffer = Buffer.from(await file.arrayBuffer());
  const [firstSheet] = await readXlsxFile(buffer).catch((error: unknown) => {
    console.error('Error reading xlsx:', error);
    throw new Error('File tidak bisa dibaca. Pastikan formatnya .xlsx dan tidak rusak.');
  });
  return (firstSheet && 'data' in firstSheet ? firstSheet.data : []) as unknown[][];
}
