'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { readSpringHousekeeping, writeSpringHousekeeping, springGradePayload } from './service';
import { auditDetail, attachmentRow, editableItems, parseContract, type AuditDetail } from './workflow';
import { dummyWarehouses, springSections } from './contracts';
import { SpringStatusBadge } from './StatusBadge';
import { WorkflowForm } from './WorkflowForm';
import { AuditSupport } from './AuditSupport';
import { RatingCriterion } from './RatingCriterion';
import { ScoringLegend } from './ScoringLegend';
import { formatAuditDate } from '../date-format';

export function AuditDialog({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
    const [detail, setDetail] = useState<AuditDetail>();
    const [answers, setAnswers] = useState<ReturnType<typeof editableItems>>([]);
    const [attachments, setAttachments] = useState<z.infer<typeof attachmentRow>[]>([]);
    const attachmentGradeIds = attachments.flatMap(file => file.gradeId == null ? [] : [file.gradeId]);
    const [attachmentBusy, setAttachmentBusy] = useState(false);
    const [filesReady, setFilesReady] = useState(false);
    const [uncertainQuestions, setUncertainQuestions] = useState<Set<number>>(new Set());
    const [attachmentVersion, setAttachmentVersion] = useState(0);
    const [supportVersion, setSupportVersion] = useState(0);
    const onFilesChange = useCallback((files: { gradeId?: number | null }[]) => {
        setAttachments(files as z.infer<typeof attachmentRow>[]);
    }, []);
    const [dirty, setDirty] = useState(false);
    const answerRevision = useRef(0);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [terminal, setTerminal] = useState<'submit' | 'cancel' | 'delete' | null>(null);
    const [refresh, setRefresh] = useState(0);
    const [loadedRefresh, setLoadedRefresh] = useState(-1);
    const [auditorName, setAuditorName] = useState('Not available');
    const [showMissing, setShowMissing] = useState(false);
    const loading = loadedRefresh !== refresh;
    useEffect(() => {
        const controller = new AbortController();
        readSpringHousekeeping(`audits/${id}`, new URLSearchParams(), controller.signal).then(body => {
            const value = parseContract(auditDetail, body);
            if (value.audit.id !== id) throw new Error('Audit identifier mismatch');
            if (!controller.signal.aborted) { setDetail(value); setAnswers(editableItems(value)); setDirty(false); setError(''); setLoadedRefresh(refresh); }
        }).catch(e => { if (!controller.signal.aborted) { setError(e instanceof Error ? e.message : 'Could not load audit'); setLoadedRefresh(refresh); } });
        return () => controller.abort();
    }, [id, refresh]);
    useEffect(() => {
        const userId = detail?.audit.checkedBy;
        if (!userId) { setAuditorName('Not available'); return; }
        fetch(`/api/scm/housekeeping/user/${userId}`, { cache: 'no-store' }).then(response => response.ok ? response.json() : null).then(body => { if (body?.name) setAuditorName(body.name); }).catch(() => undefined);
    }, [detail?.audit.checkedBy]);
    const draft = detail?.audit.status === 'Draft';
    const blocked = busy || loading || attachmentBusy || !!terminal;
    const answered = answers.filter(a => a.answered).length;
    const complete = answers.length > 0 && answered === answers.length;
    const missingAttachments = detail && draft ? answers.filter(answer => !detail.grades.some(grade => grade.itemId === answer.itemId && attachmentGradeIds.includes(grade.id))).map(answer => answer.itemId) : [];
    const persistQuestion = async (itemId: number, pendingAnswer?: ReturnType<typeof editableItems>[number]) => {
        if (!detail) return undefined;
        const answer = pendingAnswer ?? answers.find(item => item.itemId === itemId);
        if (!answer) return undefined;
        const currentAnswers = answers.map(item => item.itemId === itemId ? { ...item, ...answer, answered: true } : item);
        const revision = answerRevision.current;
        await writeSpringHousekeeping(`audits/${id}/grades`, 'PUT', springGradePayload(currentAnswers.filter(item => item.answered).map(item => ({ itemId: item.itemId, grade: item.grade, remarks: item.remarks })), detail.audit.maxGrade));
        const response = await readSpringHousekeeping(`audits/${id}`, new URLSearchParams());
        const fresh = parseContract(auditDetail, response);
        if (fresh.audit.id !== id) throw new Error('Audit identifier mismatch');
        // Keep local answers, order, and mounted controls intact during attachment autosave.
        setDetail(previous => previous && previous.audit.id === id ? { ...previous, grades: fresh.grades } : previous);
        setAnswers(previous => previous.map(item => item === answer ? { ...item, answered: true } : item));
        if (answerRevision.current === revision) setDirty(false);
        return fresh.grades.find(grade => grade.itemId === itemId)?.id;
    };
    const reload = () => { setAttachments([]); setFilesReady(false); setUncertainQuestions(new Set()); setRefresh(v => v + 1); onChanged(); };
    const close = () => { if (!blocked && (!dirty || window.confirm('Discard unsaved ratings?'))) onClose(); };
    async function save() {
        if (!detail || blocked) return;
        setBusy(true); setError('');
        try {
            const payload = springGradePayload(answers.filter(a => a.answered).map(a => ({ itemId: a.itemId, grade: a.grade, remarks: a.remarks })), detail.audit.maxGrade);
            if (!payload.length) throw new Error('Select at least one score or N/A before saving.');
            await writeSpringHousekeeping(`audits/${id}/grades`, 'PUT', payload); reload();
        } catch (e) { setError(e instanceof Error ? e.message : 'Draft save failed'); } finally { setBusy(false); }
    }
    function requestSubmit() {
        if (blocked || !filesReady || uncertainQuestions.size) return;
        if (!complete) {
            setShowMissing(true); setError('Answer every criterion with a score or N/A before submitting.');
            const first = answers.find(a => !a.answered);
            if (first) document.getElementById(`criterion-row-${first.itemId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
            return;
        }
        if (missingAttachments.length) { setShowMissing(true); setError('Attach at least one file to every question before submitting.'); const first = missingAttachments[0]; document.getElementById(`criterion-row-${first}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
        if (dirty) { setError('Save your draft before final submission.'); return; }
        setTerminal('submit');
    }
    const warehouse = detail?.audit.branchName || dummyWarehouses.find(w => w.id === detail?.audit.branchId)?.name || (detail ? `Warehouse #${detail.audit.branchId}` : '');
    return <Dialog open onOpenChange={open => { if (!open) close(); }}><DialogContent className="grid max-h-[94dvh] w-[calc(100%-1rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-3 overflow-hidden p-4 sm:max-w-4xl sm:p-6">
        <div className="space-y-3">
        <DialogHeader className="shrink-0 border-b pb-3 pr-7"><div className="flex flex-wrap items-center gap-2"><DialogTitle>Housekeeping Audit {detail?.audit.auditNo}</DialogTitle>{detail && <SpringStatusBadge status={detail.audit.status} />}</div><DialogDescription>Warehouse housekeeping evaluation{detail ? ` · ${warehouse} · ${detail.audit.auditDate}` : ''}</DialogDescription></DialogHeader>
        {detail && <div className="shrink-0 space-y-2"><div className="flex justify-between text-xs"><span>{answered} of {answers.length} criteria answered</span><span>{dirty ? 'Unsaved changes' : loading ? 'Refreshing…' : 'Saved record'}</span></div><Progress value={answers.length ? answered / answers.length * 100 : 0} aria-label="Audit completion" /><ScoringLegend maximum={detail.audit.maxGrade} /></div>}
        </div>
        <div className="min-h-0 space-y-4 overflow-y-auto pr-1">{error && <p role="alert" className="text-sm text-destructive">{error}</p>}{!detail && loading && <Skeleton className="h-48 w-full" />}
            {detail && <>
                {detail.audit.status === 'Submitted' && <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2"><p className="text-sm text-muted-foreground">Final persisted score</p><p className="text-xl font-semibold">{detail.audit.scorePercent == null ? 'No score' : `${detail.audit.scorePercent.toFixed(2)}%`}</p><p className="text-xs">{detail.audit.pointsEarned ?? '—'} / {detail.audit.pointsPossible ?? '—'} points</p></div>}
                {springSections.map(section => <section key={section}><h3 className="border-b pb-1 text-sm font-semibold">{section}</h3>{answers.filter(a => a.section === section).map(answer => {
                    const gradeId = detail.grades.find(grade => grade.itemId === answer.itemId)?.id;
                    return <RatingCriterion key={`${id}:${refresh}:${answer.itemId}`} answer={answer} maximum={detail.audit.maxGrade} editable={draft} disabled={blocked} missing={showMissing && !answer.answered} missingAttachment={missingAttachments.includes(answer.itemId)} auditId={id} gradeId={gradeId} attachments={attachments.filter(file => file.gradeId === gradeId)}
                        resolveGradeId={() => persistQuestion(answer.itemId, answer)} onBusyChange={setAttachmentBusy}
                        onUncertainChange={uncertain => setUncertainQuestions(current => { const next = new Set(current); if (uncertain) next.add(answer.itemId); else next.delete(answer.itemId); return next; })}
                        onAttachmentUploaded={() => { setFilesReady(false); setAttachmentVersion(v => v + 1); }}
                        onAttachmentRemoved={fileId => { setAttachments(current => current.filter(file => file.id !== fileId)); setFilesReady(false); setAttachmentVersion(v => v + 1); }}
                        onChange={patch => { answerRevision.current += 1; setAnswers(previous => previous.map(a => a.itemId === answer.itemId ? { ...a, ...patch } : a)); setDirty(true); setError(''); }} />;
                })}</section>)}
                 <section className="space-y-2 rounded-lg border bg-muted/20 p-3"><h3 className="text-sm font-semibold">Audit details</h3><dl className="grid gap-2 text-xs sm:grid-cols-2"><div><dt className="text-muted-foreground">Audit date</dt><dd>{formatAuditDate(detail.audit.auditDate)}</dd></div><div><dt className="text-muted-foreground">Auditor</dt><dd>{detail.audit.checkedByName || auditorName}</dd></div></dl><p className="whitespace-pre-wrap text-sm text-muted-foreground">{detail.audit.remarks || 'No additional remarks provided.'}</p></section>
                    <AuditSupport key={`${id}:${refresh}:${supportVersion}`} audit={detail.audit} grades={detail.grades} refreshKey={refresh} attachmentRefreshKey={attachmentVersion} onChanged={() => { setAttachments([]); setSupportVersion(v => v + 1); onChanged(); }} onFilesChange={onFilesChange} onFilesReadyChange={setFilesReady} hideAttachments disabled={dirty || blocked} />
            </>}
        </div>
          <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t pt-3">{draft && <><Button variant="ghost" className="text-destructive hover:text-destructive" disabled={blocked} onClick={() => setTerminal('delete')}>Delete draft</Button><div className="hidden flex-1 sm:block" /><Button variant="outline" disabled={blocked || !dirty} onClick={save}>{busy ? 'Saving…' : 'Save draft'}</Button><Button disabled={blocked || !filesReady || uncertainQuestions.size > 0 || dirty || !complete || missingAttachments.length > 0} onClick={requestSubmit}>Submit final audit</Button></>}{detail?.audit.status === 'Submitted' && <Button variant="outline" disabled={blocked} onClick={() => setTerminal('cancel')}>Cancel audit (reason required)</Button>}<Button variant="secondary" disabled={blocked} onClick={close}>Close</Button>{error && <Button variant="outline" disabled={dirty || busy} onClick={() => setRefresh(v => v + 1)}>Reload</Button>}</footer>
        {terminal && <WorkflowForm title={terminal === 'submit' ? 'Submit final audit?' : terminal === 'cancel' ? 'Cancel submitted audit?' : 'Delete draft?'} description={terminal === 'submit' ? 'Saved scores will become final. The audit automatically fulfils an eligible planned date on or before its audit date.' : 'This action cannot be undone. Cancelling a submitted audit releases its planned-date link.'} fields={terminal === 'cancel' ? [{ name: 'reason', label: 'Cancellation reason', type: 'textarea', required: true }] : []} onClose={() => setTerminal(null)} onSave={async values => {
            if (terminal === 'delete') { await writeSpringHousekeeping(`audits/${id}`, 'DELETE'); onChanged(); onClose(); }
            else { await writeSpringHousekeeping(`audits/${id}/${terminal}`, 'POST', terminal === 'cancel' ? { reason: values.reason } : {}); reload(); }
        }} />}
    </DialogContent></Dialog>;
}
export function createdAuditId(body: unknown): number {
    const direct = z.object({ id: z.number().int().positive() }).safeParse(body);
    if (direct.success) return direct.data.id;
    const nested = z.object({ audit: z.object({ id: z.number().int().positive() }) }).safeParse(body);
    if (nested.success) return nested.data.audit.id;
    throw new Error('Audit creation was not fully confirmed. Refresh the audit list before retrying.');
}
