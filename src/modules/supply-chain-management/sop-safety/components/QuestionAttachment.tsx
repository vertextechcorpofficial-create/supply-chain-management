'use client';
import { useRef, useState, type ChangeEvent } from 'react';

export function QuestionAttachment({ auditId, gradeId, module, attached, disabled, resolveGradeId, onUploaded }: { auditId: number; gradeId?: number; module: 'sop-safety' | 'housekeeping'; attached: boolean; disabled: boolean; resolveGradeId?: () => Promise<number | undefined>; onUploaded: () => void }) {
    const lock = useRef(false);
    const input = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [uncertain, setUncertain] = useState(false);
    const [error, setError] = useState('');
    const blocked = disabled || busy || uncertain;
    async function upload(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0]; event.target.value = '';
        if (!file || blocked || lock.current) return;
        if (file.size > 8 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setError('Choose a JPEG, PNG or WebP up to 8 MB.'); return; }
        lock.current = true; setBusy(true); setError('');
        try {
            const persistedGradeId = gradeId ?? await resolveGradeId?.();
            if (!persistedGradeId) { setError('Save a score before attaching.'); return; }
            const body = new FormData(); body.set('file', file); body.set('kind', 'Evidence'); body.set('gradeId', String(persistedGradeId));
            const response = await fetch(`/api/scm/${module}/files/${auditId}/upload`, { method: 'POST', body });
            if (!response.ok) { const result = await response.json().catch(() => ({})); throw new Error(result.message ?? 'Attachment upload failed.'); }
            // Keep this input locked until the authoritative attachment list is refreshed.
            setUncertain(true); onUploaded();
        } catch (cause) {
            setError(`${cause instanceof Error ? cause.message : 'Attachment upload failed.'} Reload attachments before retrying.`);
            setUncertain(true);
        } finally { lock.current = false; setBusy(false); }
    }
    return <div className="flex flex-col items-start gap-1"><input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp" disabled={blocked} onChange={event => void upload(event)} /><button type="button" disabled={blocked} onClick={() => input.current?.click()} className={`inline-flex h-11 cursor-pointer items-center rounded-md border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${attached ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-destructive/40 text-destructive'} ${blocked ? 'cursor-not-allowed opacity-50' : ''}`}>{busy ? 'Uploading...' : attached ? 'Attachment added' : 'Add attachment'}</button>{error && <span role="alert" className="max-w-64 text-[11px] text-destructive">{error}</span>}</div>;
}
