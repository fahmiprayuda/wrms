import writeXlsxFile from 'write-excel-file/node';
import { requireUser } from '@/lib/api-session';
import { buildTemplateSheets } from '@/lib/rl-instruction-xlsx';

export async function GET() {
  const user = await requireUser();
  if ('response' in user) return user.response;

  const buffer = await writeXlsxFile(buildTemplateSheets()).toBuffer();
  return new Response(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="template-instruksi-rl.xlsx"',
    },
  });
}
