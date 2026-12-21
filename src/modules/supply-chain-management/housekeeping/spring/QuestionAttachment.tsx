'use client';
import { useRef, useState, type ChangeEvent } from 'react';
import Image from 'next/image';
import { toast } from 'sonner';
import { z } from 'zod';
import { attachmentRow, parseContract } from './workflow';
import { readSpringHousekeeping } from './service';

export function QuestionAttachment({ auditId, gradeId, attached, attachments = [], disabled, resolveGradeId, onUploaded, onRemoved, onBusyChange, onUncertainChange }: { auditId: number; gradeId?: number; attached: boolean; attachments?: { id: number; fileName?: string | null; mimeType?: string | null }[]; disabled: boolean; resolveGradeId?: () => Promise<number | undefined>; onUploaded: () => void; onRemoved?: (id: number) => void; onBusyChange?: (busy: boolean) => void; onUncertainChange?: (uncertain: boolean) => void }) {
    const lock = useRef(false);
    const input = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [uncertain, setUncertain] = useState(false);
    const [error, setError] = useState('');
    const blocked = disabled || busy || uncertain;
    function start() { lock.current = true; setBusy(true); onBusyChange?.(true); setError(''); }
    function finish() { lock.current = false; setBusy(false); onBusyChange?.(false); }
    async function upload(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0]; event.target.value = '';
        if (!file || blocked || lock.current) return;
        if (file.size > 8 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { const message = 'Choose a JPEG, PNG or WebP up to 8 MB.'; setError(message); toast.error(message); return; }
        start();
        let sent = false;
        try {
            const persistedGradeId = await resolveGradeId?.() ?? gradeId;
            if (!persistedGradeId) throw new Error('Select and save a score or N/A before attaching.');
            const body = new FormData(); body.set('file', file); body.set('kind', 'Evidence'); body.set('gradeId', String(persistedGradeId));
            sent = true;
            const response = await fetch(`/api/scm/housekeeping/files/${auditId}/upload`, { method: 'POST', body });
            if (!response.ok) { const result = await response.json().catch(() => ({})); sent = response.status >= 500; throw new Error(result.message ?? 'Attachment upload failed.'); }
            onUploaded(); toast.success('Attachment uploaded.');
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'Attachment upload failed.';
            setError(message); toast.error(message); setUncertain(sent); onUncertainChange?.(sent);
        } finally { finish(); }
    }
    async function remove(id: number) {
        if (blocked || lock.current) return;
        start();
        try {
            const response = await fetch(`/api/scm/housekeeping/files/${auditId}/${id}`, { method: 'DELETE' });
            if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.message ?? 'Attachment removal failed.'); }
            onRemoved?.(id); toast.success('Attachment removed.');
        } catch (cause) { const message = cause instanceof Error ? cause.message : 'Attachment removal failed.'; setError(message); toast.error(message); setUncertain(true); onUncertainChange?.(true); }
        finally { finish(); }
    }
    return <div className="flex min-w-0 flex-col items-start gap-2"><div className="flex max-w-full flex-wrap items-center gap-2">{attachments.map(file => <div key={file.id} className="flex min-w-0 items-center gap-1 rounded border bg-muted/30 p-1"><a href={`/api/scm/housekeeping/files/${auditId}/${file.id}`} target="_blank" rel="noopener noreferrer" aria-label={`Preview ${file.fileName || 'question attachment'}`}><Image src={`/api/scm/housekeeping/files/${auditId}/${file.id}`} alt={file.fileName || 'Question attachment'} width={48} height={48} unoptimized className="size-12 rounded object-cover" /></a><span className="max-w-24 truncate text-xs text-muted-foreground">{file.fileName || 'Attachment'}</span><button type="button" className="min-h-11 px-2 text-xs text-destructive hover:underline disabled:opacity-50" disabled={blocked} onClick={() => void remove(file.id)}>Remove</button></div>)}</div><input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp" disabled={blocked} onChange={event => void upload(event)} /><button type="button" disabled={blocked} onClick={() => input.current?.click()} className={`inline-flex min-h-11 items-center rounded-md border px-3 text-xs font-medium focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 ${attached ? 'border-emerald-200 text-emerald-700' : 'border-destructive/40 text-destructive'}`}>{busy ? 'Working...' : 'Add attachment'}</button>{error && <span role="alert" className="max-w-sm break-words text-xs text-destructive">{error}</span>}{uncertain && <button type="button" disabled={disabled || busy} className="min-h-11 text-xs underline" onClick={async () => {
        if (lock.current) return;
        start();
        try { parseContract(z.array(attachmentRow), await readSpringHousekeeping(`audits/${auditId}/attachments`, new URLSearchParams())); onUploaded(); setUncertain(false); onUncertainChange?.(false); toast.success('Attachments reloaded. Check saved proof before retrying.'); }
        catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not reload attachments.'); }
        finally { finish(); }
    }}>Reload attachments before retrying</button>}</div>;
}
