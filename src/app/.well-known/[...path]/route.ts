/**
 * OAuth discovery for the Life Board connector:
 *   /.well-known/oauth-protected-resource[/api/lifeboard/mcp]
 *   /.well-known/oauth-authorization-server[/...]
 *   /.well-known/openid-configuration[/...]
 * Static files in public/.well-known are served first and are unaffected.
 */
import { NextRequest, NextResponse } from "next/server";
import {
  authorizationServerMetadata,
  getOrigin,
  isLifeboardEnabled,
  protectedResourceMetadata,
} from "@/lib/lifeboard/oauth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const first = path?.[0];
  if (!isLifeboardEnabled()) return new NextResponse(null, { status: 404 });
  const origin = getOrigin(req);
  const headers = { "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" };
  if (first === "oauth-protected-resource") return NextResponse.json(protectedResourceMetadata(origin), { headers });
  if (first === "oauth-authorization-server" || first === "openid-configuration") {
    return NextResponse.json(authorizationServerMetadata(origin), { headers });
  }
  return new NextResponse(null, { status: 404 });
}
