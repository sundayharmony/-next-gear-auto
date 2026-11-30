/**
 * Life Board MCP connector (Streamable HTTP, stateless JSON responses).
 * Auth: OAuth access token from /api/lifeboard/oauth/* (verifyLifeboardBearer).
 * Add in Claude as a custom connector: https://<site>/api/lifeboard/mcp
 */
import { NextRequest, NextResponse } from "next/server";
import {
  getOrigin,
  isLifeboardEnabled,
  protectedResourceMetadataUrl,
  verifyLifeboardBearer,
} from "@/lib/lifeboard/oauth";
import { LIFEBOARD_TOOLS } from "@/lib/lifeboard/tools";
import { createRateLimiter } from "@/lib/security/rate-limit";
import { logger } from "@/lib/utils/logger";

export const dynamic = "force-dynamic";

const limiter = createRateLimiter({ windowMs: 60_000, max: 120, prefix: "lifeboard-mcp" });
const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

type RpcReq = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

function unauthorized(req: NextRequest) {
  return new NextResponse(JSON.stringify({ error: "invalid_token" }), {
    status: 401,
    headers: {
      "Content-Type": "application/json",
      "WWW-Authenticate": `Bearer resource_metadata="${protectedResourceMetadataUrl(getOrigin(req))}", scope="lifeboard"`,
    },
  });
}

const ok = (id: RpcReq["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const fail = (id: RpcReq["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function handle(msg: RpcReq, userId: string) {
  const { id, method, params = {} } = msg;
  switch (method) {
    case "initialize": {
      const asked = String(params.protocolVersion || "");
      return ok(id, {
        protocolVersion: SUPPORTED_VERSIONS.includes(asked) ? asked : SUPPORTED_VERSIONS[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "nextgear-lifeboard", title: "NextGear Life Board", version: "1.0.0" },
        instructions:
          "NextGear Auto fleet data for MC's Life Board: upcoming trips, earnings, fleet status, open maintenance, and filing maintenance reports.",
      });
    }
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, {
        tools: LIFEBOARD_TOOLS.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: { title: t.title, openWorldHint: false, ...t.annotations },
        })),
      });
    case "tools/call": {
      const tool = LIFEBOARD_TOOLS.find((t) => t.name === params.name);
      if (!tool) return fail(id, -32602, `Unknown tool: ${String(params.name)}`);
      const args = (params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as Record<string, unknown>;
      try {
        const out = await tool.run(args, { userId });
        return ok(id, { content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out });
      } catch (e) {
        const message = e instanceof Error ? e.message : "Tool failed";
        logger.warn("LIFEBOARD_TOOL_ERROR", { tool: tool.name, message });
        return ok(id, { content: [{ type: "text", text: message }], isError: true });
      }
    }
    default:
      return fail(id, -32601, `Method not found: ${String(method)}`);
  }
}

export async function POST(req: NextRequest) {
  if (!isLifeboardEnabled()) return NextResponse.json({ error: "not_configured" }, { status: 404 });
  const claims = await verifyLifeboardBearer(req);
  if (!claims) return unauthorized(req);

  const rl = await limiter.check(`u:${claims.sub}`);
  if (!rl.allowed) return NextResponse.json(fail(null, -32000, "Rate limited"), { status: 429 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(fail(null, -32700, "Parse error"), { status: 400 });
  }
  const msgs = (Array.isArray(body) ? body : [body]) as RpcReq[];
  const replies = [];
  for (const m of msgs.slice(0, 20)) {
    if (!m || typeof m !== "object" || typeof m.method !== "string") {
      replies.push(fail(null, -32600, "Invalid request"));
      continue;
    }
    if (m.id === undefined || m.id === null) continue; // notification
    replies.push(await handle(m, claims.sub));
  }
  if (!replies.length) return new NextResponse(null, { status: 202 });
  return NextResponse.json(Array.isArray(body) ? replies : replies[0]);
}

export async function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}

export async function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
