// Documents: generate resumes / cover letters / CVs, list, edit, delete.
import { api } from '../lib/api.js';
import { getState, setSlice, setEntry } from '../state/store.js';
import { genKey } from '../state/domain.js';
import { toast, errorText, confirmAction, navigate, upsertJobs, profileGuard } from './core.js';
import { loadDetail } from './jobs.js';

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------
export async function generateDocument(jobId, kind) {
  const key = genKey(jobId, kind);
  if (getState().gen[key]?.status === 'generating') return;
  setEntry('gen', key, { status: 'generating', error: null, documentId: null, startedAt: Date.now() });
  const switched = profileGuard();
  try {
    const { document } = await api.generateDocument(jobId, kind);
    if (switched()) return;
    setEntry('gen', key, { status: 'ready', error: null, documentId: document.id });
    setEntry('docDetails', document.id, { status: 'ready', doc: document, error: null });
    upsertJobs([{ id: jobId, documents: { ...(getState().jobs.byId[jobId]?.documents || {}), [kind]: document.id } }]);
    loadDocuments();
    if (getState().details[jobId]) loadDetail(jobId, { silent: true });
  } catch (err) {
    if (switched()) return;
    setEntry('gen', key, { status: 'failed', error: errorText(err), documentId: null });
  }
}
export async function generateCv(focus) {
  const key = genKey(null, 'cv');
  if (getState().gen[key]?.status === 'generating') return;
  setEntry('gen', key, { status: 'generating', error: null, documentId: null, focus, startedAt: Date.now() });
  const switched = profileGuard();
  try {
    const { document } = await api.generateCv(focus);
    if (switched()) return;
    setEntry('gen', key, { status: 'ready', error: null, documentId: document.id });
    setEntry('docDetails', document.id, { status: 'ready', doc: document, error: null });
    loadDocuments();
    navigate(`#/documents/${document.id}`);
  } catch (err) {
    if (switched()) return;
    setEntry('gen', key, { status: 'failed', error: errorText(err), documentId: null, focus });
  }
}
/** A one-page resume for a job the user brings (pasted description and/or link). Returns the document or null. */
export async function generateCustomResume(body) {
  const key = genKey(null, 'custom');
  if (getState().gen[key]?.status === 'generating') return null;
  setEntry('gen', key, { status: 'generating', error: null, documentId: null, startedAt: Date.now() });
  const switched = profileGuard();
  try {
    const { document, documents = [document], problems = [] } = await api.generateCustomResume(body);
    if (switched()) return null;
    setEntry('gen', key, { status: 'ready', error: null, documentId: document.id });
    for (const d of documents) setEntry('docDetails', d.id, { status: 'ready', doc: d, error: null });
    loadDocuments();
    navigate(`#/documents/${document.id}`);
    if (documents.length > 1) toast(`${documents.length} documents ready — find them in the list on the left.`, 'success');
    for (const p of problems) toast(p, 'warning');
    return document;
  } catch (err) {
    if (switched()) return null;
    setEntry('gen', key, { status: 'failed', error: errorText(err), documentId: null });
    return null;
  }
}
let docsSeq = 0;
/** A profile switch: a documents answer still on the way for the previous profile is dropped. */
export function forgetDocRequests() { docsSeq++; }
export async function loadDocuments() {
  const seq = ++docsSeq;
  setSlice('docs', (d) => ({ ...d, status: d.items.length ? 'refreshing' : 'loading', error: null }));
  try {
    const { documents } = await api.listDocuments({});
    if (seq !== docsSeq) return;
    setSlice('docs', { status: 'ready', items: documents });
  } catch (err) {
    if (seq !== docsSeq) return;
    setSlice('docs', { status: 'error', error: errorText(err) });
  }
}
export async function loadDocument(docId) {
  if (getState().docDetails[docId]?.status === 'ready') return;
  setEntry('docDetails', docId, { status: 'loading', doc: null, error: null });
  try {
    const { document } = await api.getDocument(docId);
    setEntry('docDetails', docId, { status: 'ready', doc: document, error: null });
  } catch (err) {
    setEntry('docDetails', docId, { status: 'error', doc: null, error: errorText(err) });
  }
}
export async function updateDocument(docId, content, { quiet = false } = {}) {
  try {
    const { document } = await api.updateDocument(docId, content);
    setEntry('docDetails', docId, { status: 'ready', doc: document, error: null });
    loadDocuments();
    if (document.job_id && getState().details[document.job_id]) loadDetail(document.job_id, { silent: true });
    if (!quiet) toast('Document saved and PDF updated.', 'success');      // the AI editor says so in its own chat
    return document;
  } catch (err) {
    toast(errorText(err), 'danger');
    return null;
  }
}
/** Save a document's style (the preview already switched instantly; this makes the stored PDF and later downloads match). */
export async function saveDocumentStyle(docId, style) {
  try {
    const { document } = await api.setDocumentStyle(docId, style);
    setEntry('docDetails', docId, { status: 'ready', doc: document, error: null });
    return document;
  } catch (err) {
    toast(errorText(err), 'danger');
    return null;
  }
}
export async function deleteDocument(docId) {
  if (!(await confirmAction({ title: 'Delete this document?', body: 'The PDF and its history will be removed.', confirm: 'Delete', tone: 'danger' }))) return;
  try {
    await api.deleteDocument(docId);
    setEntry('docDetails', docId, undefined);
    loadDocuments();
    if (getState().route.docId === docId) navigate('#/documents');
  } catch (err) {
    toast(errorText(err), 'danger');
  }
}
