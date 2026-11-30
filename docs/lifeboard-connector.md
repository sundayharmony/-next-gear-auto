# Life Board connector

A Claude custom connector that lets MC's Life Board read fleet data and file maintenance reports.

- URL to add in Claude: `https://www.rentnextgearauto.com/api/lifeboard/mcp`
- Transport: MCP Streamable HTTP, stateless JSON (`src/app/api/lifeboard/mcp/route.ts`)
- Tools (`src/lib/lifeboard/tools.ts`):

| Tool | Access | Returns |
|------|--------|---------|
| `upcoming_trips` | read | NextGear + Turo trips in the next N days: car, renter first name, times, pickup location name, total |
| `earnings` | read | Week / month / custom revenue per car, NextGear vs Turo, prorated like Finances |
| `fleet_status` | read | Each car: id, mileage, maintenance status, on trip today, next pickup |
| `maintenance_due` | read | Pending / in-progress maintenance records |
| `report_maintenance` | write | Inserts into `maintenance_records` and updates `vehicles.maintenance_status` (same rules as `POST /api/admin/maintenance`) |

No answer includes customer phone, email, address, documents, VIN or plate.

## Auth

OAuth 2.1 authorization code + PKCE (S256), stateless JWTs signed with `LIFEBOARD_OAUTH_SECRET` (`src/lib/lifeboard/oauth.ts`).

- Discovery: `/.well-known/oauth-protected-resource/api/lifeboard/mcp`, `/.well-known/oauth-authorization-server` (`src/app/.well-known/[...path]/route.ts`)
- Client registration: DCR at `/api/lifeboard/oauth/register` and CIMD (public client, `token_endpoint_auth_method: none`)
- Redirect URIs allowed: `https://claude.ai/api/mcp/auth_callback`, `https://claude.com/api/mcp/auth_callback`, Claude Code loopback `http://localhost|127.0.0.1:<port>/callback`
- `/api/lifeboard/oauth/authorize` requires a logged-in **admin** (`nga_token`); the admin approves on a consent page
- Tokens: code 2 min, access 1 h, refresh 30 days
- Revoke all connections: rotate `LIFEBOARD_OAUTH_SECRET` in Vercel and redeploy
- If `LIFEBOARD_OAUTH_SECRET` is unset, every Life Board route returns 404

Known limits (stateless design): an authorization code can be replayed within its 2-minute life only by someone who also holds the PKCE verifier; refresh tokens are not single-use; removing an admin does not end an existing connection until the secret is rotated.

`/api/lifeboard/*` is exempt from the CSRF header check in `src/proxy.ts` (Claude calls it without cookies). The authorize POST relies on the SameSite=Strict admin cookie plus an Origin check.

## Setup

1. Vercel → Project → Settings → Environment Variables → add `LIFEBOARD_OAUTH_SECRET` (e.g. `openssl rand -base64 48`), redeploy.
2. claude.ai → Settings → Connectors → Add custom connector → name it **NextGear Life Board**, URL above.
3. Sign in to NextGear admin when asked, press Allow.
