'use client';
import { useRef, useState, type ChangeEvent } from 'react';
import Image from 'next/image';
import { toast } from 'sonner';

export function QuestionAttachment({ auditId, gradeId, module, attached, attachments = [], disabled, resolveGradeId, onUploaded, onRemoved }: { auditId: number; gradeId?: number; module: 'sop-safety' | 'housekeeping'; attached: boolean; attachments?: { id: number; fileName?: string | null; mimeType?: string | null }[]; disabled: boolean; resolveGradeId?: () => Promise<number | undefined>; onUploaded: () => void; onRemoved?: (id: number) => void }) {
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
            setUncertain(true); onUploaded(); toast.success('Attachment uploaded.');
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'Attachment upload failed.';
            setError(`${message} Reload attachments before retrying.`); toast.error(message);
            setUncertain(true);
        } finally { lock.current = false; setBusy(false); }
    }
    return <div className="flex flex-col items-start gap-1"><div className="flex flex-wrap items-center gap-2">{attachments.map(file => <div key={file.id} className="flex items-center gap-1 rounded border bg-muted/30 p-1"><Image src={`/api/scm/${module}/files/${auditId}/${file.id}`} alt={file.fileName || 'Question attachment'} width={48} height={48} unoptimized className="size-12 rounded object-cover" onError={event => { event.currentTarget.style.visibility = 'hidden'; }} /><span className="max-w-24 truncate text-xs text-muted-foreground">{file.fileName || 'Image unavailable'}</span><button type="button" className="px-1 text-[11px] text-destructive hover:underline" disabled={blocked} onClick={async () => { onRemoved?.(file.id); const response = await fetch(`/api/scm/${module}/files/${auditId}/${file.id}`, { method: 'DELETE' }); if (!response.ok) { const message = 'Attachment removal failed. Reload attachments to verify.'; setError(message); toast.error(message); } else toast.success('Attachment removed.'); }}>Remove</button></div>)}</div><div className="flex items-center gap-2"><input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp" disabled={blocked} onChange={event => void upload(event)} /><button type="button" disabled={blocked} onClick={() => input.current?.click()} className={`inline-flex h-11 cursor-pointer items-center rounded-md border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${attached ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-destructive/40 text-destructive'} ${blocked ? 'cursor-not-allowed opacity-50' : ''}`}>{busy ? 'Uploading...' : 'Add attachment'}</button></div>{error && <span role="alert" className="max-w-64 text-[11px] text-destructive">{error}</span>}</div>;
}
