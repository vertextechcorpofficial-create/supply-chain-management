import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const COOKIE_NAME = 'vos_access_token';

export async function GET(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
    const base = process.env.SPRING_API_BASE_URL;
    const token = req.cookies.get(COOKIE_NAME)?.value;
    const { path } = await context.params;
    if (!base) return NextResponse.json({ error: 'Warehouse KPI service is not configured.' }, { status: 503 });
    if (!token) return NextResponse.json({ error: 'Please sign in to view warehouse KPI details.' }, { status: 401 });
    if (!path.length || path.some(segment => !/^[a-z0-9-]+$/.test(segment))) return NextResponse.json({ error: 'Warehouse KPI route not found.' }, { status: 404 });
    try {
        const url = new URL(`${base.replace(/\/$/, '')}/api/bia/warehouse-kpi/${path.join('/')}`);
        url.search = req.nextUrl.searchParams.toString();
        const response = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(30000) });
        const body = await response.text();
        let parsed: unknown;
        try { parsed = body ? JSON.parse(body) : null; } catch { return NextResponse.json({ error: 'Warehouse KPI service returned an invalid response.' }, { status: 502 }); }
        return NextResponse.json(parsed, { status: response.status, headers: { 'Cache-Control': 'no-store' } });
    } catch { return NextResponse.json({ error: 'Warehouse KPI service is unavailable or timed out.' }, { status: 502 }); }
}
