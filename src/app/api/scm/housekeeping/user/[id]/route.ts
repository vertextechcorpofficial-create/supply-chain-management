import { NextRequest, NextResponse } from 'next/server';
import { COOKIE_NAME } from '@/lib/auth-utils';
import { currentAccess, readItems } from '@/modules/supply-chain-management/housekeeping/server/queries';
import { userLookupSchema } from '@/modules/supply-chain-management/housekeeping/shared/contracts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
    if (!req.cookies.get(COOKIE_NAME)?.value) return NextResponse.json({ message: 'Sign in required.' }, { status: 401 });
    const { id } = await context.params;
    if (!/^[1-9]\d*$/.test(id)) return NextResponse.json({ message: 'Invalid user.' }, { status: 400 });
    try {
        await currentAccess();
        const rows = await readItems('user', ['user_id', 'user_fname', 'user_lname', 'user_email'], { user_id: { _eq: Number(id) } }, userLookupSchema);
        const user = rows[0];
        return NextResponse.json({ name: user ? [user.user_fname, user.user_lname].filter(Boolean).join(' ') || user.user_email || `User #${id}` : `User #${id}` }, { headers: { 'Cache-Control': 'no-store' } });
    } catch { return NextResponse.json({ name: `User #${id}` }, { headers: { 'Cache-Control': 'no-store' } }); }
}
