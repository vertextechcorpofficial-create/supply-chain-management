export type KpiReason = 'NOT_BUILT' | 'NO_DATA' | 'TRACK_ONLY' | 'NO_WEIGHT' | null;
export type KpiUnit = 'PERCENT' | 'DAYS' | 'PESOS' | 'PESOS_PER_CASE' | string;

export type SupplyChainKpi = {
    key: string;
    label: string;
    unit: KpiUnit;
    value: number | null;
    target: number | null;
    direction: 'AT_LEAST' | 'AT_MOST' | 'TRACK_ONLY' | string;
    score: number | null;
    meetsTarget: boolean | null;
    weight: number;
    included: boolean;
    reason: KpiReason;
    counts: Record<string, number> | null;
    drillDown: string | null;
};

export type SupplyChainDepartment = {
    key: string;
    label: string;
    weight: number;
    score: number | null;
    included: boolean;
    reason: KpiReason;
    weightCovered: number;
    kpis: SupplyChainKpi[];
};

export type SupplyChainSummary = {
    from: string;
    to: string;
    overallScore: number | null;
    overallTargetPercent: number | null;
    meetsTarget: boolean | null;
    weightCovered: number;
    departmentsIncluded: number;
    departmentsTotal: number;
    settingsVersion: number | null;
    settingsEffectiveFrom: string | null;
    departments: SupplyChainDepartment[];
};

export const reasonLabel: Record<Exclude<KpiReason, null>, string> = {
    NOT_BUILT: 'Not available yet',
    NO_DATA: 'No data for this period',
    TRACK_ONLY: 'For tracking only',
    NO_WEIGHT: 'Not scored (weight 0)',
};

export function formatKpiValue(value: number | null, unit: KpiUnit) {
    if (value === null) return '—';
    if (unit === 'PERCENT') return `${value.toFixed(2)}%`;
    if (unit === 'DAYS') return `${value.toFixed(1)} days`;
    if (unit === 'PESOS' || unit === 'PESOS_PER_CASE') return `₱${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
    return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}
