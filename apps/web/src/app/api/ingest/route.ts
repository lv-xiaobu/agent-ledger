import { handleIngest } from "@/lib/ingest";

export async function POST(req: Request) {
  return handleIngest(req);
}
