import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb';
import { Separator } from '@/components/ui/separator';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { NavUser } from '@/components/shared/app-sidebar/nav-user';
import { cookies } from 'next/headers';
import SupplyChainKpiDashboard from '@/modules/supply-chain-management/business-analytics/supply-chain-kpi/SupplyChainKpiDashboard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const COOKIE_NAME = 'vos_access_token';

function userFromToken(token: string | undefined) {
    let payload: Record<string, unknown> = {};
    try {
        if (token) {
            const part = token.split('.')[1]?.replace(/-/g, '+').replace(/_/g, '/');
            payload = part ? JSON.parse(Buffer.from(part + '='.repeat((4 - part.length % 4) % 4), 'base64').toString('utf8')) : {};
        }
    } catch { payload = {}; }
    const first = String(payload.firstName ?? payload.Firstname ?? '');
    const last = String(payload.lastName ?? payload.LastName ?? '');
    const email = String(payload.email ?? payload.Email ?? '');
    return { name: [first, last].filter(Boolean).join(' ') || email || 'User', email, avatar: '/avatars/shadcn.jpg' };
}

export default async function Page() {
    const token = (await cookies()).get(COOKIE_NAME)?.value;
    return <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
        <header className="relative z-10 flex h-14 shrink-0 items-center justify-between border-b bg-background shadow-sm sm:h-16">
            <div className="flex h-full min-w-0 items-center gap-2 px-3 sm:px-4"><SidebarTrigger className="-ml-1 shrink-0" /><Separator orientation="vertical" className="hidden mr-2 data-[orientation=vertical]:h-4 sm:block" /><Breadcrumb><BreadcrumbList><BreadcrumbItem className="hidden md:block"><BreadcrumbLink href="#">Management</BreadcrumbLink></BreadcrumbItem><BreadcrumbSeparator className="hidden md:block" /><BreadcrumbItem><BreadcrumbPage>Supply Chain KPIs</BreadcrumbPage></BreadcrumbItem></BreadcrumbList></Breadcrumb></div>
            <div className="flex h-full items-center px-2 sm:px-4"><NavUser user={userFromToken(token)} /></div>
        </header>
        <main className="min-h-0 min-w-0 flex-1 overflow-hidden"><SupplyChainKpiDashboard /></main>
    </div>;
}
