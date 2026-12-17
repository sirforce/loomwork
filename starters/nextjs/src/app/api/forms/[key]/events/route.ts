import { formsClient } from '@/lib/cms';
import { handleEvent } from '@/lib/loomwork/forms';

/** Form funnel counters: `{ "type": "view" | "start" }`, forwarded to the forms API. */
export const dynamic = 'force-dynamic';

export async function POST(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const r = await handleEvent(formsClient(), (await params).key, await req.json().catch(() => null));
  return Response.json(r.body, { status: r.status });
}
