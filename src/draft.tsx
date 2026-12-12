import { cn } from 'cn';
import { AlertCircle, AlertTriangle, ArrowLeft, Check, CheckCircle2, ClipboardCopy, Loader2, RotateCcw, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { toast, Toaster } from 'sonner';
import { useConsultation } from './lib/consultationContext';
import type { ClinicalDraft } from './lib/types/clinicaldraft';
import { DRAFT_SECTION_LABELS, DRAFT_SECTION_ORDER } from './lib/types/clinicaldraft';
import { ConsultationApiError, processConsultation } from './lib/processConsultation';

type SectionKey = keyof ClinicalDraft;
const NOT_DOCUMENTED = 'Not documented';
const blankEditors = (): Partial<Record<SectionKey, string>> => ({});

export default function Draft() {
  const navigate = useNavigate();
  const location = useLocation();
  const { draft, transcript, setDraft, clearSession } = useConsultation();
  const [saved, setSaved] = useState<ClinicalDraft | null>(draft);
  const [editors, setEditors] = useState<Partial<Record<SectionKey, string>>>(blankEditors);
  const [modified, setModified] = useState<Set<SectionKey>>(new Set());
  const [approvedAt, setApprovedAt] = useState<Date | null>(null);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [regenError, setRegenError] = useState('');
  const [showRegenConfirm, setShowRegenConfirm] = useState(false);
  const [showApprove, setShowApprove] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [showUnsaved, setShowUnsaved] = useState(false);
  const [pendingAction, setPendingAction] = useState<null | 'regen' | 'end' | 'approve'>(null);
  const [navigateTarget, setNavigateTarget] = useState('');

  const unsaved = useMemo(() => Object.entries(editors).some(([key, value]) => value !== saved?.[key as SectionKey]), [editors, saved]);
  useEffect(() => {
    const interceptNavigation = (event: MouseEvent) => {
      if (!unsaved || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!(target instanceof HTMLAnchorElement) || target.origin !== window.location.origin || target.pathname === location.pathname) return;
      event.preventDefault(); event.stopPropagation();
      setNavigateTarget(`${target.pathname}${target.search}${target.hash}`); setPendingAction(null); setShowUnsaved(true);
    };
    window.addEventListener('click', interceptNavigation, true);
    return () => window.removeEventListener('click', interceptNavigation, true);
  }, [unsaved, location.pathname]);
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => { if (unsaved) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [unsaved]);
  const [prevDraft, setPrevDraft] = useState(draft);
  if (draft !== prevDraft) {
    setPrevDraft(draft);
    setSaved(draft);
  }

  const revokeApproval = () => { if (approvedAt) { setApprovedAt(null); toast('Approval revoked because the draft changed.'); } };
  const startEdit = (key: SectionKey) => setEditors(current => ({ ...current, [key]: saved?.[key] ?? '' }));
  const cancelEdit = (key: SectionKey) => setEditors(current => { const next = { ...current }; delete next[key]; return next; });
  const changeEdit = (key: SectionKey, value: string) => { revokeApproval(); setAcknowledged(false); setEditors(current => ({ ...current, [key]: value })); };
  const saveValues = (keys: SectionKey[]) => {
    if (!saved) return;
    const next = { ...saved };
    const changed = new Set(modified);
    keys.forEach(key => { if (Object.hasOwn(editors, key)) { next[key] = editors[key] ?? ''; if (next[key] !== saved[key]) changed.add(key); } });
    setSaved(next); setDraft(next); setModified(changed); setEditors(current => { const remaining = { ...current }; keys.forEach(key => delete remaining[key]); return remaining; });
    if (keys.some(key => Object.hasOwn(editors, key) && editors[key] !== saved[key])) revokeApproval();
  };
  const saveAll = () => { saveValues(Object.keys(editors) as SectionKey[]); toast.success('All section changes saved.'); };
  const saveAndContinue = () => { saveAll(); setShowUnsaved(false); if (navigateTarget) { const target = navigateTarget; setNavigateTarget(''); navigate(target); } else if (pendingAction === 'regen') setShowRegenConfirm(true); else if (pendingAction === 'approve') { setAcknowledged(false); setShowApprove(true); } else if (pendingAction === 'end') { clearSession(); navigate('/patients'); } setPendingAction(null); };
  const discardAndContinue = () => { setEditors(blankEditors()); setShowUnsaved(false); if (navigateTarget) { const target = navigateTarget; setNavigateTarget(''); navigate(target); } else if (pendingAction === 'regen') setShowRegenConfirm(true); else if (pendingAction === 'approve') { setAcknowledged(false); setShowApprove(true); } else if (pendingAction === 'end') { clearSession(); navigate('/patients'); } setPendingAction(null); };
  const continueEditing = () => { setShowUnsaved(false); setPendingAction(null); setNavigateTarget(''); };

  const copyDraft = useCallback(async () => {
    if (!saved) return;
    const body = DRAFT_SECTION_ORDER.map(key => `${DRAFT_SECTION_LABELS[key]}\n${'─'.repeat(DRAFT_SECTION_LABELS[key].length)}\n${saved[key] || NOT_DOCUMENTED}`).join('\n\n');
    try { await navigator.clipboard.writeText(`CLINICAL DRAFT${approvedAt ? ' — APPROVED' : ''}\n${approvedAt ? `Approved: ${approvedAt.toLocaleString()}\n` : ''}\n${body}`); toast.success('Draft copied to clipboard.'); }
    catch { toast.error('Could not copy to clipboard. Please select and copy manually.'); }
  }, [saved, approvedAt]);

  const regenerate = async () => {
    setShowRegenConfirm(false);
    if (!transcript.length) { toast.error('No original transcript is available to regenerate from.'); return; }
    setIsRegenerating(true); setRegenError('');
    try {
      const next = await processConsultation(transcript.join('\n'));
      setSaved(next); setDraft(next); setEditors(blankEditors()); setModified(new Set()); setApprovedAt(null); toast.success('Draft regenerated successfully.');
    } catch (error) { setRegenError(error instanceof ConsultationApiError ? error.message : 'Could not regenerate the draft. The current saved draft is unchanged.'); }
    finally { setIsRegenerating(false); }
  };

  if (!saved) return <div className="flex flex-col items-center justify-center py-24 gap-4"><Toaster richColors position="top-right"/><AlertCircle size={40} className="text-text-muted opacity-40"/><h3 className="text-xl font-semibold">No Draft Available</h3><p className="text-text-muted text-sm text-center max-w-md">A clinical draft is generated after you complete and process a consultation.</p><button onClick={() => navigate('/patients')} className="flex items-center gap-2 px-4 py-2 bg-primary text-white rounded-lg text-sm"><ArrowLeft size={16}/>Go to Patients</button></div>;

  const status = unsaved ? 'Unsaved Changes' : approvedAt ? 'Approved' : acknowledged ? 'Reviewed' : modified.size ? 'Modified' : 'AI Generated';
  const statusClass = status === 'Approved' ? 'bg-emerald-100 text-emerald-800' : status === 'Unsaved Changes' ? 'bg-amber-100 text-amber-800' : status === 'Modified' ? 'bg-blue-100 text-blue-800' : status === 'Reviewed' ? 'bg-emerald-100 text-emerald-800' : 'bg-surface-muted text-text-muted';
  const requestRegen = () => { if (unsaved) { setPendingAction('regen'); setShowUnsaved(true); } else setShowRegenConfirm(true); };
  const requestEnd = () => { if (unsaved) { setPendingAction('end'); setShowUnsaved(true); } else { clearSession(); navigate('/patients'); } };
  const requestApproval = () => { if (unsaved || Object.keys(editors).length > 0) { setPendingAction('approve'); setShowUnsaved(true); } else { setAcknowledged(false); setShowApprove(true); } };
  // R-11: "approve" label updated to disclose session-only status
  const approve = () => { setApprovedAt(new Date()); setShowApprove(false); setAcknowledged(false); toast.success('Clinical draft marked as reviewed for this session (not saved).'); };

  return <div className="flex flex-col min-h-0 pb-12">
    <Toaster richColors position="top-right"/>
    <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 mb-5 flex items-start gap-3"><ShieldAlert size={18} className="text-amber-600 shrink-0 mt-0.5"/><div><p className="text-sm font-semibold text-amber-800">AI-Generated Clinical Draft — Clinician Review Required</p><p className="text-xs text-amber-700 mt-0.5">Generated documentation may contain errors. Review and correct the draft before approval. Approval indicates clinician responsibility for this reviewed draft.</p></div></div>
    {regenError && <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 mb-4 text-sm text-red-700"><strong>Regeneration Failed</strong><p>{regenError}</p></div>}
    <header className="flex flex-wrap items-center justify-between gap-3 border-b pb-4 mb-6 max-lg:pr-12"><div className="flex items-center gap-3"><button onClick={() => navigate('/results')} className="flex items-center gap-1 text-sm text-text-muted hover:text-primary"><ArrowLeft size={16}/>Back to Results</button><span className="text-text-muted">|</span><h3 className="text-xl font-semibold">Clinical Draft</h3><span className={cn('text-xs font-semibold px-2 py-1 rounded-full', statusClass)}>{status}</span></div><div className="flex items-center gap-2 flex-wrap"><button onClick={requestRegen} disabled={isRegenerating || transcript.length === 0} className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm border bg-surface disabled:opacity-50">{isRegenerating ? <Loader2 size={14} className="animate-spin"/> : <RotateCcw size={14}/>}Regenerate</button><button onClick={saveAll} disabled={!unsaved} className="px-3 py-2 rounded-lg text-sm border border-primary text-primary disabled:opacity-40">Save All Changes</button><button onClick={copyDraft} className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm border bg-surface"><ClipboardCopy size={14}/>Copy Draft</button><button onClick={requestApproval} disabled={isRegenerating || !!approvedAt} title="Reviewed in this session only — no data is saved" className={cn('flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold text-white disabled:opacity-50', approvedAt ? 'bg-emerald-600' : 'bg-primary hover:bg-primary-hover')}><Check size={14}/>{approvedAt ? 'Reviewed (session only)' : 'Mark as Reviewed'}</button></div></header>
    {approvedAt && <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3 mb-5 flex items-center gap-3"><CheckCircle2 size={16} className="text-emerald-600"/><p className="text-sm text-emerald-800"><strong>Approved for this session.</strong> {approvedAt.toLocaleString()}</p></div>}
    {unsaved && <div className="text-sm text-amber-800 mb-3">Unsaved section edits. Save each section or use Save All Changes.</div>}
    <div className="flex flex-col gap-4">{DRAFT_SECTION_ORDER.map(key => {
      const value = saved[key] ?? ''; const editing = Object.hasOwn(editors, key); const shown = editing ? editors[key] ?? '' : value; const empty = shown.trim() === '' || shown.trim().toLowerCase() === NOT_DOCUMENTED.toLowerCase(); const flags = key === 'missingInformationAndFlags';
      return <section key={key} className={cn('rounded-xl border p-5', flags ? 'border-amber-200 bg-amber-50' : empty ? 'border-border bg-surface/50' : 'border-border bg-surface')}><div className="flex items-center justify-between mb-3"><div className="flex items-center gap-2">{flags ? <AlertTriangle size={15} className="text-amber-600"/> : empty ? <AlertCircle size={15} className="text-text-muted"/> : null}<h4 className="text-sm font-semibold">{DRAFT_SECTION_LABELS[key]}</h4>{empty && <span className="text-xs text-text-muted bg-surface-muted px-2 py-0.5 rounded-full">Not documented</span>}{modified.has(key) && <span className="text-xs text-blue-700 bg-blue-100 px-2 py-0.5 rounded-full">Edited</span>}</div>{!editing && <button disabled={isRegenerating} onClick={() => startEdit(key)} className="text-xs text-text-muted hover:text-primary">Edit</button>}</div>
        {editing ? <><textarea value={shown} onChange={event => changeEdit(key, event.target.value)} rows={Math.max(4, (value.match(/\n/g) ?? []).length + 3)} className="w-full border border-primary rounded-lg px-3 py-2 text-sm bg-surface-muted resize-y focus:outline-none focus:ring-2 focus:ring-primary/40"/><div className="flex gap-3 mt-2"><button onClick={() => saveValues([key])} className="flex items-center gap-1 text-xs font-semibold text-primary"><CheckCircle2 size={13}/>Save</button><button onClick={() => cancelEdit(key)} className="text-xs text-text-muted">Cancel</button></div></> : <div className={cn('text-sm leading-relaxed whitespace-pre-wrap', empty ? 'text-text-muted italic' : flags ? 'text-amber-900' : 'text-text')}>{empty ? NOT_DOCUMENTED : value}</div>}</section>;
    })}</div>
    <div className="mt-8 pt-6 border-t flex flex-wrap items-center justify-between gap-4"><button onClick={requestEnd} className="text-sm text-text-muted hover:text-error">End Session &amp; Clear Data</button><div className="flex gap-3"><button onClick={saveAll} disabled={!unsaved} className="px-4 py-2 rounded-lg text-sm border border-primary text-primary disabled:opacity-40">Save All Changes</button><button onClick={copyDraft} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm border bg-surface"><ClipboardCopy size={14}/>Copy Draft</button><button onClick={requestApproval} disabled={isRegenerating || !!approvedAt} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-primary text-white disabled:opacity-50"><Check size={14}/>Approve Draft</button></div></div>
    {showRegenConfirm && <Modal title="Regenerate Draft?" description="The current draft will be replaced with a new draft based on the original Whisper transcript. Saved doctor edits will be replaced after successful regeneration. The current draft stays intact if generation fails." onClose={() => setShowRegenConfirm(false)}><button onClick={() => setShowRegenConfirm(false)} className="px-4 py-2 rounded-lg border text-sm">Cancel</button><button onClick={regenerate} className="px-4 py-2 rounded-lg bg-primary text-white text-sm">Regenerate</button></Modal>}
    {showApprove && <Modal title="Approve Clinical Draft?" description="Please confirm that you have reviewed the generated clinical documentation, checked its accuracy and corrected any necessary information. Approval indicates that you take responsibility for this reviewed draft." onClose={() => setShowApprove(false)}><label className="flex gap-2 text-sm mb-4"><input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)}/>I have reviewed the documentation, including all Not documented fields.</label><div className="flex gap-3 justify-end"><button onClick={() => setShowApprove(false)} className="px-4 py-2 rounded-lg border text-sm">Go Back to Review</button><button disabled={!acknowledged} onClick={approve} className="px-4 py-2 rounded-lg bg-primary text-white text-sm disabled:opacity-50">Confirm Approval</button></div></Modal>}
    {showUnsaved && <Modal title="Unsaved Changes" description="Save or discard your open section edits before continuing." onClose={continueEditing}><div className="flex flex-wrap gap-2 justify-end"><button onClick={continueEditing} className="px-3 py-2 rounded-lg border text-sm">Continue Editing</button><button onClick={discardAndContinue} className="px-3 py-2 rounded-lg border text-sm">Discard Changes</button><button onClick={saveAndContinue} className="px-3 py-2 rounded-lg bg-primary text-white text-sm">Save Changes</button></div></Modal>}
  </div>;
}

function Modal({ title, description, onClose, children }: { title: string; description: string; onClose: () => void; children: ReactNode }) {
  return <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" role="dialog" aria-modal="true"><div className="bg-surface rounded-xl shadow-2xl p-6 max-w-lg w-full border border-border"><div className="flex justify-between items-start"><h4 className="font-semibold">{title}</h4><button onClick={onClose} className="text-sm text-text-muted hover:text-text">Close</button></div><p className="text-sm text-text-muted mt-2 mb-5">{description}</p>{children}</div></div>;
}
