'use client';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { checkerService } from '../service';
import type { CheckerAction } from '../contracts';
import type { attachmentRow, AuditDetail } from '../../spring/workflow';
import { CheckerActionStatus } from './CheckerStatus';
import { dummyWarehouses } from '../../spring/contracts';

export function EvidenceList({ files, auditId }: { files: z.infer<typeof attachmentRow>[]; auditId: number }) {
    return <div className="grid gap-2 sm:grid-cols-2">{files.map(f => <div key={f.id} className="flex items-center gap-2 rounded-lg border bg-muted/30 p-2"><a className="min-w-0 flex-1 text-sm underline" href={`/api/scm/housekeeping/files/${auditId}/${f.id}`} target="_blank" rel="noopener noreferrer">{f.fileName || 'View evidence'}</a><span className="shrink-0 text-xs text-muted-foreground">{f.mimeType}</span></div>)}</div>;
}

export function CheckerResultDetails({ auditId, branchId, onClose, onAction }: { auditId: number; branchId: number; onClose: () => void; onAction: (action: CheckerAction) => void }) {
    const [data, setData] = useState<{ detail: AuditDetail; actions: CheckerAction[]; files: z.infer<typeof attachmentRow>[] }>();
    const [error, setError] = useState('');
    const [preview, setPreview] = useState<{ href: string; name: string } | null>(null);
    useEffect(() => {
        const controller = new AbortController();
        Promise.all([checkerService.audit(auditId, branchId, controller.signal), checkerService.auditActions(auditId, branchId, controller.signal), checkerService.attachments(auditId, branchId, controller.signal)]).then(([detail, actions, files]) => { if (!controller.signal.aborted) setData({ detail, actions, files }); }).catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Audit unavailable.'); });
        return () => controller.abort();
    }, [auditId, branchId]);
    return <Dialog open onOpenChange={open => { if (!open) onClose(); }}><DialogContent className="flex max-h-[94dvh] w-[calc(100%-1rem)] flex-col gap-4 overflow-hidden p-4 sm:max-w-4xl sm:p-6"><DialogHeader className="shrink-0 border-b pb-3"><DialogTitle>Housekeeping Audit {data?.detail.audit.auditNo}</DialogTitle><DialogDescription>Read-only submitted inspection</DialogDescription></DialogHeader>
        {error && <p role="alert">{error}</p>}{!data && !error && <p role="status">Loading result…</p>}
        {data && <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1"><div className="rounded-lg border bg-muted/20 p-3 text-sm"><div className="grid gap-2 sm:grid-cols-3"><div><p className="text-xs text-muted-foreground">Audit date</p><p>{data.detail.audit.auditDate}</p></div><div><p className="text-xs text-muted-foreground">Warehouse</p><p>{data.detail.audit.branchName || dummyWarehouses.find(warehouse => warehouse.id === branchId)?.name || `Warehouse #${branchId}`}</p></div><div><p className="text-xs text-muted-foreground">Official score</p><p className="font-semibold">{data.detail.audit.scorePercent == null ? 'No applicable score' : `${data.detail.audit.scorePercent}%`}</p></div></div></div>
            {Array.from(new Set(data.detail.grades.map(grade => grade.section))).map(section => <section key={section} className="overflow-hidden rounded-xl border"><h3 className="border-b bg-muted/30 px-3 py-2 text-sm font-semibold">{section}</h3><div className="divide-y">{data.detail.grades.filter(grade => grade.section === section).map(grade => { const files = data.files.filter(file => file.gradeId === grade.id); return <div key={grade.id} className="px-3 py-3 text-sm"><div className="flex items-start justify-between gap-3"><div className="min-w-0 flex-1"><p className="font-medium">{grade.description}</p><p className="mt-1 text-xs text-muted-foreground">Grade: {grade.grade === null ? 'N/A' : `${grade.grade}/${data.detail.audit.maxGrade}`} · Weight: {grade.weight}</p>{grade.remarks && <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{grade.remarks}</p>}</div><div className="flex shrink-0 items-start gap-2">{files.map(file => <button key={file.id} type="button" className="overflow-hidden rounded-md border bg-muted/30 p-1 hover:ring-2 hover:ring-primary" onClick={() => setPreview({ href: `/api/scm/housekeeping/files/${auditId}/${file.id}`, name: file.fileName || 'Evidence' })}><Image src={`/api/scm/housekeeping/files/${auditId}/${file.id}`} alt={file.fileName || 'Evidence'} width={80} height={60} unoptimized className="size-20 rounded object-cover" /></button>)}<span className="rounded bg-muted px-2 py-0.5 text-xs">Read-only</span></div></div></div>; })}</div></section>)}
            {data.files.some(file => file.gradeId == null) && <section className="space-y-2"><h3 className="text-sm font-semibold">Unlinked evidence</h3><EvidenceList files={data.files.filter(file => file.gradeId == null)} auditId={auditId} /></section>}
            <section className="space-y-2"><h3 className="text-sm font-semibold">Corrective actions</h3>{data.actions.map(action => <div key={action.id} className="space-y-2 rounded border p-3"><p>{action.description}</p><CheckerActionStatus status={action.status} /><Button variant="outline" onClick={() => onAction({ ...action, auditId, branchId })}>View action</Button></div>)}</section>
        </div>}<div className="flex shrink-0 justify-end border-t pt-3"><Button variant="outline" onClick={onClose}>Close</Button></div>{preview && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-6" role="dialog" aria-label={preview.name} onClick={() => setPreview(null)}><div className="relative max-h-full max-w-full rounded-lg bg-white p-2" onClick={event => event.stopPropagation()}><Image src={preview.href} alt={preview.name} width={1000} height={800} unoptimized className="max-h-[80vh] w-auto object-contain" /><Button size="sm" variant="secondary" className="absolute right-3 top-3" onClick={() => setPreview(null)}>Close</Button></div></div>}
    </DialogContent></Dialog>;
}
