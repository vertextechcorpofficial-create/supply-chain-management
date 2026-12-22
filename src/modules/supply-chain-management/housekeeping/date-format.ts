export function formatAuditDate(value: string | null | undefined) {
    if (!value) return '—';
    const parsed = new Date(`${value.slice(0, 10)}T12:00:00`);
    if (Number.isNaN(parsed.getTime())) return value;
    return parsed.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' });
}
