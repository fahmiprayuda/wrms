import { requireUser } from '@/lib/api-session';
import { buildTemplateCsv } from '@/lib/master-data-import';

export async function GET() {
  const user = await requireUser();
  if ('response' in user) return user.response;

  return new Response(buildTemplateCsv(), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="template-master-data-retur.csv"',
    },
  });
}
