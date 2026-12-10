'use client';

import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, RefreshCw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { formatKpiValue, reasonLabel, type SupplyChainDepartment, type SupplyChainSummary } from './types';

const isoToday = () => new Date().toISOString().slice(0, 10);
const monthStart = () => `${isoToday().slice(0, 7)}-01`;
const accentColors = ['#73b8e7', '#7196e5', '#59bdd8', '#59bdd8', '#91acd0', '#91acd0'];

function scoreColor(score: number | null) {
    return score === null ? 'text-slate-400' : score >= 90 ? 'text-emerald-600' : score >= 75 ? 'text-amber-600' : 'text-rose-600';
}

function findRows(value: unknown): Record<string, unknown>[] {
    if (Array.isArray(value) && value.every(row => typeof row === 'object' && row !== null && !Array.isArray(row))) return value as Record<string, unknown>[];
    if (value && typeof value === 'object') {
        for (const child of Object.values(value)) {
            const rows = findRows(child);
            if (rows.length) return rows;
        }
    }
    return [];
}

function DepartmentCard({ department, index, onDrillDown }: { department: SupplyChainDepartment; index: number; onDrillDown: (label: string, path: string) => void }) {
    return <section className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm dark:border-[#354958] dark:bg-[#182732]" style={{ borderTop: `8px solid ${accentColors[index % accentColors.length]}` }}>
        <div className="px-4 pb-2 pt-3"><div className="flex items-start justify-between gap-3"><h2 className="text-lg font-bold" style={{ color: accentColors[index % accentColors.length] }}>{department.label}</h2><span className={`text-lg font-bold ${scoreColor(department.score)}`}>{department.score === null ? '—' : `${department.score.toFixed(1)}%`}</span></div><p className="text-xs text-slate-500 dark:text-[#aebdca]">{department.included ? `Weight coverage ${department.weightCovered.toFixed(0)}%` : reasonLabel[department.reason as keyof typeof reasonLabel] || 'Not scored'}</p></div>
        <div className="px-4 pb-3">{department.kpis.map(kpi => <div key={kpi.key} className="flex items-center justify-between gap-3 border-t border-slate-200 py-1.5 text-sm dark:border-[#2b3d49]"><div className="min-w-0"><p className="truncate text-slate-800 dark:text-[#e6edf2]">{kpi.label}</p>{kpi.reason && <p className="text-[11px] text-slate-500 dark:text-[#91a5b5]">{reasonLabel[kpi.reason]}</p>}</div><div className="flex shrink-0 items-center gap-2"><span className={`font-semibold ${scoreColor(kpi.meetsTarget === null ? null : kpi.value)}`}>{formatKpiValue(kpi.value, kpi.unit)}</span>{kpi.drillDown && <button type="button" className="text-blue-600 hover:text-blue-800 dark:text-[#75b8e7] dark:hover:text-white" onClick={() => onDrillDown(kpi.label, kpi.drillDown!)} aria-label={`View ${kpi.label} details`}><ExternalLink className="size-3.5" /></button>}</div></div>)}</div>
    </section>;
}

export default function SupplyChainKpiDashboard() {
    const [from, setFrom] = useState(monthStart());
    const [to, setTo] = useState(isoToday());
    const [data, setData] = useState<SupplyChainSummary | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [refreshKey, setRefreshKey] = useState(0);
    const [drillDown, setDrillDown] = useState<{ label: string; path: string } | null>(null);
    const [drillDownData, setDrillDownData] = useState<{ rows: Record<string, unknown>[]; total: number; page: number; pageSize: number }>();
    const [drillDownLoading, setDrillDownLoading] = useState(false);
    const [drillDownError, setDrillDownError] = useState('');
    const query = useMemo(() => new URLSearchParams({ from, to }).toString(), [from, to]);
    useEffect(() => {
        const controller = new AbortController();
        fetch(`/api/scm/business-analytics/supply-chain-kpi/summary?${query}`, { signal: controller.signal, cache: 'no-store' }).then(async response => {
            const body = await response.json();
            if (!response.ok) throw new Error(body.error || body.message || 'Unable to load Supply Chain KPIs.');
            setData(body as SupplyChainSummary);
            setError('');
        }).catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Unable to load Supply Chain KPIs.'); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, [query, refreshKey]);
    const departments = data?.departments ?? [];
    const openDrillDown = async (label: string, path: string, page = 1) => {
        const warehousePath = path.startsWith('/api/bia/warehouse-kpi');
        const apiPath = warehousePath ? path : path.replace('/api/bia/supply-chain-kpi', '');
        setDrillDown({ label, path: apiPath }); setDrillDownLoading(true); setDrillDownError(''); setDrillDownData(undefined);
        try {
            const endpoint = warehousePath ? apiPath : `/api/scm/business-analytics/supply-chain-kpi${apiPath}`;
            const response = await fetch(`${endpoint}?from=${from}&to=${to}${warehousePath ? `&page=${page}&pageSize=25` : `&outcome=all&page=${page}&pageSize=25`}`, { cache: 'no-store' });
            const body = await response.json();
            if (!response.ok) throw new Error(body.error || 'Unable to load drill-down data.');
            const rows = findRows(body);
            const metadata = body && typeof body === 'object' ? body as Record<string, unknown> : {};
            const nestedMetadata = metadata.data && typeof metadata.data === 'object' ? metadata.data as Record<string, unknown> : {};
            setDrillDownData({ rows, total: Number(metadata.total ?? nestedMetadata.total ?? rows.length), page: Number(metadata.page ?? nestedMetadata.page ?? page), pageSize: Number(metadata.pageSize ?? nestedMetadata.pageSize ?? 25) });
        } catch (cause) { setDrillDownError(cause instanceof Error ? cause.message : 'Unable to load drill-down data.'); } finally { setDrillDownLoading(false); }
    };
    return <div className="h-full min-h-0 overflow-y-auto overflow-x-hidden bg-white text-slate-900 dark:bg-[#0d161d] dark:text-[#edf2f6]">
        <div className="min-h-full px-4 py-5 sm:px-8 sm:py-6">
        <header className="mx-auto max-w-[1480px] border-b border-slate-200 pb-3 dark:border-[#344653]"><div className="flex items-center justify-between text-xs font-semibold tracking-[0.24em] text-blue-600 dark:text-[#70b6e5]"><span>ROOCH HOLDINGS <span className="px-1 text-slate-400 dark:text-[#8ca4b8]">×</span> MEN2 MANUFACTURING</span><span className="tracking-normal text-slate-500 dark:text-[#afbfcd]">10</span></div></header>
        <main className="mx-auto max-w-[1480px]">
            <div className="flex flex-wrap items-end justify-between gap-4 py-6"><div><h1 className="text-4xl font-bold tracking-tight text-slate-900 dark:text-[#edf2f6] sm:text-5xl">Supply Chain KPIs</h1><p className="mt-3 text-base text-slate-500 dark:text-[#afbfcd] sm:text-lg">Month KPI: OTIF ≥98% <span className="px-2">|</span> COO owns strategic supply planning <span className="px-2">|</span> Proposed departmental targets</p></div><div className="flex flex-wrap items-end gap-2 text-slate-700 dark:text-[#dce5eb]"><div><label className="mb-1 block text-[11px] uppercase tracking-wider text-slate-500 dark:text-[#8ea2b2]" htmlFor="supply-chain-from">From</label><Input className="h-9 border-slate-300 bg-white text-slate-900 dark:border-[#425765] dark:bg-[#172630] dark:text-[#edf2f6]" id="supply-chain-from" type="date" value={from} onChange={event => setFrom(event.target.value)} /></div><div><label className="mb-1 block text-[11px] uppercase tracking-wider text-slate-500 dark:text-[#8ea2b2]" htmlFor="supply-chain-to">To</label><Input className="h-9 border-slate-300 bg-white text-slate-900 dark:border-[#425765] dark:bg-[#172630] dark:text-[#edf2f6]" id="supply-chain-to" type="date" value={to} onChange={event => setTo(event.target.value)} /></div><Button className="h-9 border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-[#425765] dark:bg-[#172630] dark:text-[#edf2f6] dark:hover:bg-[#263b49]" variant="outline" onClick={() => setRefreshKey(value => value + 1)} disabled={loading}><RefreshCw className="mr-2 size-3.5" />Refresh</Button></div></div>
            {error && <div className="mb-5 flex items-center justify-between border border-rose-400/50 bg-rose-950/30 p-3 text-sm text-rose-200"><span>{error}</span><Button variant="outline" className="border-rose-300/50 text-rose-100" onClick={() => setRefreshKey(value => value + 1)}>Retry</Button></div>}
            {loading && !data ? <div className="grid gap-4 md:grid-cols-3"><Skeleton className="h-72 bg-[#182732]" /><Skeleton className="h-72 bg-[#182732]" /><Skeleton className="h-72 bg-[#182732]" /></div> : data && <>
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-y border-slate-200 py-3 dark:border-[#344653]"><div><span className="text-sm uppercase tracking-[0.16em] text-slate-500 dark:text-[#afbfcd]">OTIF (Supply Chain)</span><span className={`ml-3 text-2xl font-bold ${scoreColor(data.overallScore)}`}>{data.overallScore === null ? '—' : `${data.overallScore.toFixed(2)}%`}</span></div><span className="text-xs text-slate-500 dark:text-[#afbfcd]">{data.departmentsIncluded} of {data.departmentsTotal} departments · {data.weightCovered.toFixed(0)}% weight covered · Target {data.overallTargetPercent ?? '—'}%</span></div>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{departments.map((department, index) => <DepartmentCard key={department.key} department={department} index={index} onDrillDown={openDrillDown} />)}</div>
                <p className="mt-5 border-t border-slate-200 pt-3 text-xs text-slate-500 dark:border-[#344653] dark:text-[#9eafbc]">Strategic Planning 2027 / Systemize. Control. Optimize. Scale.</p>
            </>}
        </main>
        {drillDown && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4" role="dialog" aria-modal="true" aria-label={`${drillDown.label} details`}><div className="max-h-[85vh] w-full max-w-6xl overflow-hidden rounded-xl bg-white shadow-2xl"><div className="flex items-center justify-between border-b px-5 py-4"><div><h2 className="text-lg font-semibold text-slate-900">{drillDown.label}</h2><p className="text-xs text-slate-500">{from} to {to} · Showing misses and exceptions</p></div><Button size="icon" variant="ghost" onClick={() => setDrillDown(null)} aria-label="Close drill-down"><X className="size-4" /></Button></div><div className="max-h-[calc(85vh-80px)] overflow-auto p-5">{drillDownLoading ? <Skeleton className="h-48 w-full" /> : drillDownError ? <p className="text-sm text-destructive">{drillDownError}</p> : drillDownData && <>{drillDownData.rows.length === 0 ? <p className="text-sm text-slate-500">No rows found for this period.</p> : <div className="overflow-x-auto rounded-lg border"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{Object.keys(drillDownData.rows[0]).map(key => <th key={key} className="whitespace-nowrap px-3 py-2 font-medium">{key.replace(/[A-Z]/g, letter => ` ${letter}`).replace(/^./, letter => letter.toUpperCase())}</th>)}</tr></thead><tbody>{drillDownData.rows.map((row, index) => <tr key={index} className="border-t"><>{Object.keys(drillDownData.rows[0]).map(key => <td key={key} className="whitespace-nowrap px-3 py-2 text-slate-700">{row[key] === null || row[key] === undefined ? '—' : typeof row[key] === 'object' ? JSON.stringify(row[key]) : String(row[key])}</td>)}</></tr>)}</tbody></table></div>}<div className="mt-3 flex items-center justify-between gap-3"><p className="text-xs text-slate-500">{drillDownData?.total ?? 0} total rows · Page {drillDownData?.page ?? 1} of {Math.max(1, Math.ceil((drillDownData?.total ?? 0) / (drillDownData?.pageSize ?? 25)))}</p><div className="flex gap-2"><Button size="sm" variant="outline" disabled={!drillDownData || drillDownData.page <= 1 || drillDownLoading} onClick={() => drillDown && openDrillDown(drillDown.label, drillDown.path, (drillDownData?.page ?? 1) - 1)}>Previous</Button><Button size="sm" variant="outline" disabled={!drillDownData || drillDownData.page * drillDownData.pageSize >= drillDownData.total || drillDownLoading} onClick={() => drillDown && openDrillDown(drillDown.label, drillDown.path, (drillDownData?.page ?? 1) + 1)}>Next</Button></div></div></>}</div></div></div>}
        </div>
    </div>;
}
