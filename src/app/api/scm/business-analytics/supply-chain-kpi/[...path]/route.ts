import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const COOKIE_NAME = 'vos_access_token';
const allowedRoots = new Set(['summary', 'settings', 'history', 'logistics', 'procurement', 'scco']);
const allowedQuery = new Set(['from', 'to', 'outcome', 'page', 'pageSize', 'tripId', 'purchaseOrderId']);

function error(message: string, status: number) { return NextResponse.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } }); }

async function handle(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
    const base = process.env.SPRING_API_BASE_URL;
    const token = req.cookies.get(COOKIE_NAME)?.value;
    if (!base) return error('Supply Chain KPI service is not configured.', 503);
    if (!token) return error('Please sign in to view Supply Chain KPIs.', 401);
    const { path } = await context.params;
    if (!path.length || !allowedRoots.has(path[0]) || path.some(part => !/^[a-z0-9-]+$/.test(part))) return error('Supply Chain KPI route not found.', 404);
    const query = new URLSearchParams();
    for (const [key, value] of req.method === 'GET' ? req.nextUrl.searchParams : []) {
        if (!allowedQuery.has(key) || query.has(key) || value.length > 100) return error('Unsupported or duplicate query parameter.', 400);
        query.set(key, value);
    }
    if (req.method === 'GET' && path[0] === 'summary' && (!query.has('from') || !query.has('to'))) return error('from and to are required.', 400);
    try {
        const url = new URL(`${base.replace(/\/$/, '')}/api/bia/supply-chain-kpi/${path.join('/')}`);
        url.search = query.toString();
        const body = req.method === 'GET' ? undefined : await req.text();
        if (body && body.length > 256000) return error('Request body is too large.', 413);
        const response = await fetch(url, { method: req.method, headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body } : {}), cache: 'no-store', signal: AbortSignal.timeout(30000) });
        const responseBody = await response.text();
        let parsed: unknown;
        try { parsed = responseBody ? JSON.parse(responseBody) : null; } catch { return error('The KPI service returned an invalid response.', 502); }
        return NextResponse.json(parsed, { status: response.status, headers: { 'Cache-Control': 'no-store' } });
    } catch { return error('The Supply Chain KPI service is unavailable or timed out.', 502); }
}
export const GET = handle;
export const POST = handle;
export const DELETE = handle;
