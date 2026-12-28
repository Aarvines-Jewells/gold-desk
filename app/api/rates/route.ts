import { getBoard } from "@/lib/board";
import { query } from "@/lib/db";
import { agentRatesPayload, type AgentStore } from "@/lib/rates-agent";

export const dynamic = "force-dynamic";

export async function GET() {
  const [board, stores] = await Promise.all([
    getBoard(),
    query<AgentStore>("select code, name, address, city, pincode, phone, hours from stores where active and not is_test order by id"),
  ]);
  return Response.json(agentRatesPayload(board, stores), { headers: { "Cache-Control": "no-store" } });
}
