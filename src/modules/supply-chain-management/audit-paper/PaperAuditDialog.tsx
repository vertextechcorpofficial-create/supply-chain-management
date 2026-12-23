'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import { Check, FileImage, Printer, ScanLine, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';
import styles from './PaperAuditDialog.module.css';
import { recognizePaperPage, type OmrAnswer } from './omr';

const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
const maxFileSize = 8 * 1024 * 1024;
function gradeOptions(maximum: number) {
    const values = Array.from({ length: Math.floor(maximum) + 1 }, (_, value) => value);
    return Number.isInteger(maximum) ? values : [...values, maximum];
}

export type PaperChecklistItem = {
    id: number;
    section: string;
    description: string;
    weight: number;
    sortOrder: number;
};

export type PaperChecklist = {
    id: number;
    name: string;
    description: string | null;
    maxGrade: number;
    items: PaperChecklistItem[];
};

export type PaperChecklistSummary = Pick<PaperChecklist, 'id' | 'name' | 'description' | 'maxGrade'>;

export type PaperAuditAnswer = {
    itemId: number;
    grade?: number | null;
    remarks: string;
};

export type PaperAuditDraft = {
    checklistId: number;
    auditDate: string;
    area: string;
    remarks: string;
    maxGrade: number;
    answers: Array<PaperAuditAnswer & { grade: number | null }>;
    scanFiles: File[];
};

type PaperAuditStep = 'setup' | 'recognized' | 'review' | 'ready';

export function PaperAuditDialog({
    open,
    initialMode,
    initialChecklistId,
    initialDate,
    scopeLabel,
    checklistSummaries,
    loadChecklist,
    onCreateDraft,
    onDraftCreated,
    onClose,
}: {
    open: boolean;
    initialMode: 'scan' | 'print';
    initialChecklistId?: number;
    initialDate: string;
    scopeLabel: string;
    checklistSummaries: PaperChecklistSummary[];
    loadChecklist: (id: number, signal?: AbortSignal) => Promise<PaperChecklist>;
    onCreateDraft?: (draft: PaperAuditDraft) => Promise<{ id?: number } | void>;
    onDraftCreated?: (id: number) => void;
    onClose: () => void;
}) {
    const [mode, setMode] = useState(initialMode);
    const [step, setStep] = useState<PaperAuditStep>('setup');
    const [checklistId, setChecklistId] = useState(initialChecklistId ? String(initialChecklistId) : '');
    const [detail, setDetail] = useState<PaperChecklist>();
    const [loading, setLoading] = useState(false);
    const [loadError, setLoadError] = useState('');
    const [scanFiles, setScanFiles] = useState<File[]>([]);
    const [answers, setAnswers] = useState<Record<number, PaperAuditAnswer>>({});
    const [recognition, setRecognition] = useState<Record<number, OmrAnswer>>({});
    const [auditDate, setAuditDate] = useState(initialDate);
    const [area, setArea] = useState('');
    const [remarks, setRemarks] = useState('');
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const [recognizing, setRecognizing] = useState(false);
    useEffect(() => { if (error) toast.error(error); }, [error]);
    const [createdId, setCreatedId] = useState<number>();
    const input = useRef<HTMLInputElement>(null);
    const cameraVideo = useRef<HTMLVideoElement>(null);
    const [cameraHost, setCameraHost] = useState<HTMLDivElement | null>(null);
    const cameraStream = useRef<MediaStream | null>(null);
    const [cameraOpen, setCameraOpen] = useState(false);
    const [cameraReady, setCameraReady] = useState(false);
    const [cameraStreamVersion, setCameraStreamVersion] = useState(0);
    const [capturing, setCapturing] = useState(false);
    const cameraRequest = useRef(0);
    const recognitionRequest = useRef(0);
    const recognitionBusy = useRef(false);
    const captureBusy = useRef(false);
    const selectedId = checklistId ? Number(checklistId) : null;

    useEffect(() => {
        if (!open) return;
        setMode(initialMode);
        setStep('setup');
        setChecklistId(initialChecklistId ? String(initialChecklistId) : '');
        setDetail(undefined);
        setScanFiles([]);
        setAnswers({});
        setRecognition({});
        setAuditDate(initialDate);
        setArea('');
        setRemarks('');
        setError('');
        setLoadError('');
        setCreatedId(undefined);
        setRecognizing(false);
    }, [open, initialChecklistId, initialDate, initialMode]);

    useEffect(() => {
        recognitionRequest.current++;
        recognitionBusy.current = false;
        setRecognizing(false);
        setRecognition({});
        if (!open || selectedId === null) return;
        const controller = new AbortController();
        setLoading(true);
        setLoadError('');
        setDetail(undefined);
        loadChecklist(selectedId, controller.signal).then(value => {
            if (controller.signal.aborted) return;
            const items = [...value.items].filter(item => item.description.trim()).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
            setDetail({ ...value, items });
            setAnswers(Object.fromEntries(items.map(item => [item.id, { itemId: item.id, remarks: '' }])) as Record<number, PaperAuditAnswer>);
        }).catch(cause => {
            if (!controller.signal.aborted) setLoadError(cause instanceof Error ? cause.message : 'Unable to load checklist questions.');
        }).finally(() => {
            if (!controller.signal.aborted) setLoading(false);
        });
        return () => controller.abort();
    }, [loadChecklist, open, selectedId]);

    useEffect(() => {
        if (!open || !detail) return;
        document.body.dataset.paperAuditPrint = 'true';
        return () => { delete document.body.dataset.paperAuditPrint; };
    }, [detail, open]);
    useEffect(() => {
        if (!open) closeCamera();
        const cameraGeneration = cameraRequest;
        const recognitionGeneration = recognitionRequest;
        return () => {
            cameraGeneration.current++;
            recognitionGeneration.current++;
            recognitionBusy.current = false;
            cameraStream.current?.getTracks().forEach(track => track.stop());
            cameraStream.current = null;
        };
    }, [open]);
    useEffect(() => {
        if (!cameraOpen || !cameraStream.current || !cameraVideo.current) return;
        const video = cameraVideo.current;
        video.srcObject = cameraStream.current;
        let active = true;
        const ready = () => { if (active && video.videoWidth > 0 && video.videoHeight > 0) setCameraReady(true); };
        video.onloadeddata = ready;
        if (video.readyState >= 2) ready();
        void video.play().then(ready).catch(() => { if (active) { closeCamera(); setError('Camera preview could not start. Retry the camera or upload an image.'); } });
        return () => { active = false; video.onloadeddata = null; video.srcObject = null; };
    }, [cameraOpen, cameraStreamVersion]);

    const [previews, setPreviews] = useState<Array<{ file: File; url: string }>>([]);
    useEffect(() => {
        const next = scanFiles.map(file => ({ file, url: URL.createObjectURL(file) }));
        setPreviews(next);
        return () => next.forEach(preview => URL.revokeObjectURL(preview.url));
    }, [scanFiles]);

    const grades = useMemo(() => {
        if (!detail) return [];
        return gradeOptions(detail.maxGrade);
    }, [detail]);
    const answered = detail?.items.filter(item => answers[item.id]?.grade !== undefined).length ?? 0;
    const complete = !!detail && detail.items.length > 0 && answered === detail.items.length;
    const recognizedCount = Object.values(recognition).filter(result => result.status === 'RECOGNIZED').length;

    function addFiles(files: FileList | File[]) {
        const next = Array.from(files);
        const invalid = next.find(file => file.size > maxFileSize || !imageTypes.includes(file.type));
        if (invalid) {
            setError('Choose JPEG, PNG or WebP images up to 8 MB each.');
            return;
        }
        setError('');
        setScanFiles(current => [...current, ...next].slice(0, 10));
    }
    async function openCamera() {
        if (cameraOpen || recognitionBusy.current) return;
        if (!window.isSecureContext) {
            toast.error('Camera access requires HTTPS or localhost. Open this site over HTTPS; HTTP LAN addresses cannot use the camera. Use Add scan images to upload instead.');
            return;
        }
        if (!navigator.mediaDevices?.getUserMedia) {
            toast.error('Camera access is not supported by this browser. Use a browser with camera support or Add scan images.');
            return;
        }
        const request = ++cameraRequest.current;
        setError('');
        setCameraReady(false);
        setCameraOpen(true);
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
            if (request !== cameraRequest.current) { stream.getTracks().forEach(track => track.stop()); return; }
            cameraStream.current = stream;
            setCameraStreamVersion(value => value + 1);
        } catch (cause) {
            if (request !== cameraRequest.current) return;
            closeCamera();
            const name = cause instanceof Error ? cause.name : '';
            const message = name === 'NotAllowedError' || name === 'PermissionDeniedError'
                ? 'Camera access was denied. Allow camera access in browser/site and device settings. An embedded page or server Permissions Policy may also block access.'
                : name === 'NotFoundError' || name === 'DevicesNotFoundError'
                    ? 'No camera was found. Connect or enable a camera and try again.'
                    : name === 'NotReadableError' || name === 'TrackStartError'
                        ? 'The camera could not be read. Close other apps using it and check device settings before retrying.'
                        : name === 'SecurityError'
                            ? 'Camera access is disabled by browser security or site policy. Check browser settings and the site Permissions Policy.'
                            : `Camera could not start. ${cause instanceof Error ? cause.message : 'Check camera availability and browser settings.'}`;
            toast.error(`${message} Use Add scan images to upload instead.`);
        }
    }
    function closeCamera() { cameraRequest.current++; cameraStream.current?.getTracks().forEach(track => track.stop()); cameraStream.current = null; if (cameraVideo.current) cameraVideo.current.srcObject = null; captureBusy.current = false; setCapturing(false); setCameraReady(false); setCameraOpen(false); }
    function captureCameraFrame() {
        if (captureBusy.current) return;
        const request = cameraRequest.current;
        const video = cameraVideo.current; if (!video || !video.videoWidth || !cameraReady) { setError('Wait for the camera preview to become ready before capturing.'); return; }
        captureBusy.current = true;
        setCapturing(true);
        try {
        const maxDimension = 1920; const scale = Math.min(1, maxDimension / Math.max(video.videoWidth, video.videoHeight));
        const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(video.videoWidth * scale)); canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Browser image processing is unavailable.');
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(blob => {
            if (request !== cameraRequest.current) return;
            captureBusy.current = false; setCapturing(false);
            if (!blob) { setError('The camera frame could not be converted into an image. Retry capture or upload an image.'); return; }
            addFiles([new File([blob], `paper-scan-${Date.now()}.jpg`, { type: 'image/jpeg' })]); closeCamera();
        }, 'image/jpeg', 0.82);
        } catch (cause) { captureBusy.current = false; setCapturing(false); setError(cause instanceof Error ? cause.message : 'Camera capture failed. Retry or upload an image.'); }
    }

    function updateAnswer(itemId: number, patch: Partial<PaperAuditAnswer>) {
        setAnswers(current => ({ ...current, [itemId]: { ...current[itemId], itemId, ...patch } }));
        setError('');
    }

    function printChecklist() {
        if (!detail) return;
        window.print();
    }

    async function beginReview() {
        if (recognitionBusy.current) return;
        if (!detail || !detail.items.length) {
            setError('Select a checklist and wait for its questions to load before reviewing scans.');
            return;
        }
        if (!scanFiles.length) {
            setError('Upload at least one scan image before starting manual review.');
            return;
        }
        setError('');
        if (scanFiles.length !== 1) {
            setError('Automatic recognition supports one complete page only. Remove extra images; multipage question mapping is not supported.');
            return;
        }
        const request = ++recognitionRequest.current;
        recognitionBusy.current = true;
        try {
            setRecognizing(true);
            setRecognition({});
            setAnswers(current => Object.fromEntries(detail.items.map(item => [item.id, { ...current[item.id], itemId: item.id, grade: undefined, remarks: current[item.id]?.remarks ?? '' }])) as Record<number, PaperAuditAnswer>);
            console.log('[PaperAuditPaper] recognition started', { file: scanFiles[0].name, size: scanFiles[0].size, questions: detail.items.length });
            const detected: Record<number, OmrAnswer> = {};
            for (const answer of await recognizePaperPage(scanFiles[0], detail.items, detail.maxGrade)) detected[answer.itemId] = answer;
            if (request !== recognitionRequest.current) return;
            console.log('[PaperAuditPaper] recognition completed', { recognized: Object.keys(detected).length });
            setRecognition(detected);
            setAnswers(current => Object.fromEntries(detail.items.map(item => [item.id, { ...current[item.id], itemId: item.id, grade: detected[item.id]?.grade, remarks: current[item.id]?.remarks ?? '' }])) as Record<number, PaperAuditAnswer>);
        } catch (cause) { if (request !== recognitionRequest.current) return; setRecognition({}); setError(cause instanceof Error ? cause.message : 'Automatic recognition failed. Retry or choose manual review.'); return; } finally { if (request === recognitionRequest.current) { recognitionBusy.current = false; setRecognizing(false); } }
        setStep('recognized');
    }

    async function createDraft() {
        if (!detail || !complete || saving) return;
        const draft: PaperAuditDraft = {
            checklistId: detail.id,
            auditDate,
            area,
            remarks,
            maxGrade: detail.maxGrade,
            answers: detail.items.map(item => answers[item.id]).filter((answer): answer is PaperAuditAnswer & { grade: number | null } => answer?.grade !== undefined),
            scanFiles,
        };
        setSaving(true);
        setError('');
        try {
            const result = onCreateDraft ? await onCreateDraft(draft) : undefined;
            if (result?.id) {
                setCreatedId(result.id);
                onDraftCreated?.(result.id);
            }
            setStep('ready');
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Draft creation failed. Reload the audit list before retrying.');
        } finally {
            setSaving(false);
        }
    }

    const title = mode === 'print' ? 'Print paper audit checklist' : step === 'review' ? `Review scanned paper audit${recognizedCount ? ` · ${recognizedCount} recognized` : ''}` : 'Scan paper audit';
    return <>
        <Dialog open={open} onOpenChange={nextOpen => { if (!nextOpen && !saving) onClose(); }}>
            <DialogContent className={`${styles.dialog} paper-audit-dialog-ui flex min-h-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl`} onInteractOutside={event => { if (saving || cameraOpen) event.preventDefault(); }} onEscapeKeyDown={event => { if (cameraOpen) { event.preventDefault(); closeCamera(); } else if (saving) event.preventDefault(); }}>
                <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 text-left">
                    <div className="flex flex-wrap items-center gap-2"><DialogTitle className="text-base">{title}</DialogTitle><span className="rounded border bg-muted px-2 py-0.5 text-[10px] font-medium">Manual review</span></div>
                    <DialogDescription className="text-xs">{scopeLabel} · Select the live checklist so the paper form and review use the same questions and grading scale. OMR checks answer-row count, not checklist identity. Without an authoritative QR-linked snapshot, equal-count forms cannot be distinguished; verify the printed questions before accepting grades.</DialogDescription>
                </DialogHeader>
                <div className={styles.scrollViewport} data-paper-audit-scroll>
                 <fieldset disabled={recognizing} inert={cameraOpen} className={`${styles.fields} space-y-4 px-5 py-4`}>
                    {step !== 'ready' && <div className="flex flex-wrap items-center gap-2 text-xs"><Button type="button" size="sm" variant={mode === 'scan' ? 'default' : 'outline'} onClick={() => { setMode('scan'); setStep('setup'); setError(''); }}> <ScanLine className="mr-1.5 size-3.5" />Scan paper</Button><Button type="button" size="sm" variant={mode === 'print' ? 'default' : 'outline'} onClick={() => { setMode('print'); setStep('setup'); setError(''); }}><Printer className="mr-1.5 size-3.5" />Print checklist</Button></div>}
                    {step === 'setup' && <>
                        <div className="grid gap-3 rounded-lg border bg-muted/20 p-3 sm:grid-cols-2">
                            <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="paper-audit-checklist">Checklist *</Label><select id="paper-audit-checklist" className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={checklistId} onChange={event => { setChecklistId(event.target.value); setError(''); }}><option value="">Select an active checklist</option>{checklistSummaries.map(checklist => <option key={checklist.id} value={checklist.id}>{checklist.name} · max {checklist.maxGrade}</option>)}</select></div>
                            <div className="space-y-1.5"><Label htmlFor="paper-audit-date">Audit date *</Label><Input id="paper-audit-date" type="date" value={auditDate} onChange={event => setAuditDate(event.target.value)} /></div>
                            <div className="space-y-1.5"><Label htmlFor="paper-audit-area">Area / zone</Label><Input id="paper-audit-area" value={area} onChange={event => setArea(event.target.value)} /></div>
                            <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="paper-audit-remarks">Remarks</Label><Textarea id="paper-audit-remarks" rows={2} value={remarks} onChange={event => setRemarks(event.target.value)} /></div>
                        </div>
                        {loading && <p role="status" className="text-sm text-muted-foreground">Loading checklist questions...</p>}
                        {loadError && <p role="alert" className="text-sm text-destructive">{loadError}</p>}
                        {mode === 'scan' && <div className="space-y-3 rounded-lg border border-dashed p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold">Paper scan images</h3><p className="text-xs text-muted-foreground">Upload one or more JPEG, PNG, or WebP images, up to 8 MB each.</p></div><div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="outline" disabled={!detail || scanFiles.length >= 10} onClick={() => void openCamera()}><ScanLine className="mr-1.5 size-3.5" />Take photo</Button><Button type="button" size="sm" variant="outline" disabled={!detail || scanFiles.length >= 10} onClick={() => input.current?.click()}><Upload className="mr-1.5 size-3.5" />Add scan images</Button></div><input ref={input} className="sr-only" type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={event => { if (event.target.files) addFiles(event.target.files); event.target.value = ''; }} /></div>{!scanFiles.length && <p className="py-2 text-xs text-muted-foreground">No scan images uploaded yet.</p>}<div className="grid gap-2 sm:grid-cols-2">{previews.map(({ file, url }) => <div key={`${file.name}:${file.lastModified}`} className="flex items-center gap-2 rounded border bg-muted/20 p-2"><Image src={url} alt="" width={48} height={48} unoptimized className="size-12 rounded object-cover" /><FileImage className="size-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 truncate text-xs">{file.name}</span><button type="button" className="rounded p-1 text-muted-foreground hover:text-foreground" aria-label={`Remove ${file.name}`} onClick={() => setScanFiles(current => current.filter(candidate => candidate !== file))}><X className="size-4" /></button></div>)}</div></div>}
                    </>}
                    {step === 'recognized' && detail && <section className="space-y-3" aria-label="Recognized paper audit answers"><div className="rounded-lg border bg-blue-50 p-4 text-blue-950 dark:bg-blue-950/30 dark:text-blue-100"><h3 className="text-sm font-semibold">Paper scan processed</h3><p className="mt-1 text-xs">The browser detected {recognizedCount} answers. Review the results or choose manual correction before creating the draft.</p></div><div className="overflow-hidden rounded-lg border"><div className="grid grid-cols-[1fr_auto] border-b bg-muted/40 px-3 py-2 text-xs font-semibold"><span>Question</span><span>Detected answer</span></div>{detail.items.map(item => { const result = recognition[item.id]; return <div key={item.id} className="flex items-center justify-between gap-3 border-b px-3 py-3 text-sm last:border-b-0"><span>{item.description}</span><span className={result?.status === 'RECOGNIZED' ? 'font-semibold text-emerald-700' : 'font-medium text-amber-700'}>{result?.status === 'RECOGNIZED' ? result.grade === null ? 'N/A' : String(result.grade) : result?.status === 'AMBIGUOUS' ? 'Needs review' : 'Blank'}</span></div>; })}</div></section>}
{step === 'review' && detail && <section className="space-y-3" aria-label="Manual paper audit review"><div className="rounded-lg border bg-muted/20 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold">Manual question mapping</h3><p className="mt-1 text-xs text-muted-foreground">Choose one grade from 0 to {detail.maxGrade}, or N/A, for every question. {scanFiles.length} scan image{scanFiles.length === 1 ? '' : 's'} remain attached to this browser session.</p></div><span className="text-xs font-medium">{answered} / {detail.items.length} answered</span></div></div>{[...new Set(detail.items.map(item => item.section))].map(section => <div key={section} className="overflow-hidden rounded-lg border"><div className="border-b bg-muted/40 px-3 py-2 text-xs font-semibold">{section}</div><div className="divide-y">{detail.items.filter(item => item.section === section).map(item => { const answer = answers[item.id]; return <div key={item.id} className="space-y-2 p-3"><div className="flex items-start justify-between gap-3"><p className="text-sm font-medium leading-5">{item.description}</p><span className="shrink-0 text-[11px] text-muted-foreground">Weight {item.weight}</span></div><div role="group" aria-label={`Grade for ${item.description}`} className="flex flex-wrap gap-1.5">{grades.map(grade => <Button key={grade} type="button" size="sm" className="h-9 min-w-9 px-2" variant={answer?.grade === grade ? 'default' : 'outline'} aria-pressed={answer?.grade === grade} onClick={() => updateAnswer(item.id, { grade })}>{grade}</Button>)}<Button type="button" size="sm" className="h-9 px-3" variant={answer?.grade === null ? 'default' : 'outline'} aria-pressed={answer?.grade === null} onClick={() => updateAnswer(item.id, { grade: null })}>N/A</Button></div><Input aria-label={`Remark for ${item.description}`} placeholder="Optional remark" value={answer?.remarks ?? ''} onChange={event => updateAnswer(item.id, { remarks: event.target.value })} /></div>; })}</div></div>)}</section>}
                    {step === 'ready' && <div className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-100"><p className="flex items-center gap-2 text-sm font-semibold"><Check className="size-4" />Manual review is ready</p><p className="text-xs">{createdId ? `Draft audit #${createdId} was created with the reviewed grades.` : onCreateDraft ? 'The reviewed values were sent to the existing draft flow.' : 'Reviewed values are held in this dialog only. No draft API was supplied.'} Scan images remain local and were not sent to a backend endpoint.</p></div>}
                </fieldset>
                </div>
                 {recognizing && <div className="shrink-0 border-t px-5 py-3"><p role="status">Recognizing scan. Please wait...</p></div>}
                <DialogFooter inert={cameraOpen} className="paper-audit-dialog-ui shrink-0 border-t bg-muted/20 px-5 py-3">
                    <Button type="button" size="sm" variant="outline" disabled={saving} onClick={onClose}>Close</Button>
                    {error && mode === 'scan' && step === 'setup' && detail && scanFiles.length > 0 && <Button type="button" size="sm" variant="outline" disabled={recognizing} onClick={() => { setRecognition({}); setError(''); setStep('review'); }}>Review manually</Button>}
                    {step === 'setup' && detail && <>
                        <Button type="button" size="sm" variant="outline" disabled={recognizing || cameraOpen} onClick={printChecklist}><Printer className="mr-1.5 size-3.5" />{mode === 'print' ? 'Print checklist' : 'Print blank checklist'}</Button>
                        {mode === 'scan' && <Button type="button" size="sm" disabled={!scanFiles.length || !detail.items.length || loading || recognizing || cameraOpen} onClick={() => void beginReview()}>{recognizing ? 'Recognizing...' : 'Review scans'}</Button>}
                    </>}
                    {step === 'recognized' && <><Button type="button" size="sm" variant="outline" onClick={() => setStep('setup')}>Back to scans</Button><Button type="button" size="sm" onClick={() => setStep('review')}>Review / correct manually</Button></>}
                    {step === 'review' && <><Button type="button" size="sm" variant="outline" onClick={() => setStep('setup')}>Back to scans</Button><Button type="button" size="sm" disabled={!complete || saving} onClick={() => void createDraft()}>{saving ? 'Creating draft...' : onCreateDraft ? 'Create draft with reviewed grades' : 'Keep reviewed values'}</Button></>}
                    {step === 'ready' && <Button type="button" size="sm" onClick={onClose}>Done</Button>}
                </DialogFooter>
                <div ref={setCameraHost} />
                </DialogContent>
        </Dialog>
        {detail && <PaperAuditPrintSheet detail={detail} scopeLabel={scopeLabel} auditDate={auditDate} area={area} />}
        {cameraOpen && cameraHost && createPortal(<div className="absolute inset-0 z-[9999] flex items-center justify-center bg-black/70 p-4" onClick={event => event.stopPropagation()}><div className="w-full max-w-2xl rounded-xl bg-background p-4 shadow-2xl"><video ref={cameraVideo} className="max-h-[55dvh] w-full rounded-lg bg-black" playsInline muted /><p role="status" className="mt-2 text-xs text-muted-foreground">{capturing ? 'Capturing photo...' : cameraReady ? 'Camera ready.' : 'Starting camera...'}</p>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<div className="mt-3 flex justify-end gap-2"><Button type="button" variant="outline" autoFocus onClick={closeCamera}>Cancel</Button><Button type="button" disabled={!cameraReady || capturing} onClick={captureCameraFrame}>Capture photo</Button></div></div></div>, cameraHost)}
    </>;
}

function PaperAuditPrintSheet({ detail, scopeLabel, auditDate, area }: { detail: PaperChecklist; scopeLabel: string; auditDate: string; area: string }) {
    const grades = gradeOptions(detail.maxGrade);
    return <div className={styles.printSheet}>
        <header className={styles.printHeader}><div><p className={styles.printKicker}>Supply Chain Management</p><h1>{detail.name}</h1><p>{detail.description || 'Paper audit checklist'}</p></div><div className={styles.printMeta}><p><strong>Warehouse:</strong> {scopeLabel}</p><p><strong>Audit date:</strong> {auditDate || '________________'}</p><p><strong>Area / zone:</strong> {area || '________________'}</p></div></header>
        <div className={styles.printScale}><strong>Grading scale:</strong> {grades.map(grade => <span key={grade}>[ ] {grade}</span>)} <span>[ ] N/A</span></div>
        <table><thead><tr><th className={styles.number}>#</th><th>Question</th><th className={styles.weight}>Weight</th><th className={styles.grade}>Grade / N/A</th><th>Remarks</th></tr></thead><tbody>{detail.items.map((item, index) => <tr key={item.id}><td className={styles.number}>{index + 1}</td><td><strong>{item.section}</strong><br />{item.description}</td><td className={styles.weight}>{item.weight}</td><td className={styles.grade}>{grades.map(grade => <span key={grade} className={styles.gradeBox}>{grade}</span>)}<span className={styles.gradeBox}>N/A</span></td><td className={styles.remarks} /></tr>)}</tbody></table>
        <footer className={styles.printFooter}>Browser OMR proposes filled answers. Review detected results and correct any blank or ambiguous marks before submission.</footer>
    </div>;
}
