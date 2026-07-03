import { createLocalIndex } from 'local-first-rag';
import './style.css';

interface Note {
  id: string;
  text: string;
}

/**
 * This app keeps its own tiny list of notes (for the "All notes" UI and to know what to
 * render before the index has loaded) — local-first-rag itself only ever needs the search
 * index. The two are separate concerns: this localStorage list is the canonical document
 * store; the semantic index built by createLocalIndex() is a derived, secondary index over
 * it, and it persists on its own via IndexedDB. Notice there's no re-indexing step on load
 * below — search works immediately against whatever was added in a previous session.
 */
const NOTES_STORAGE_KEY = 'local-first-rag-notes-app:notes';

function loadNotes(): Note[] {
  try {
    const raw = localStorage.getItem(NOTES_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Note[]) : [];
  } catch {
    return [];
  }
}

function saveNotes(notes: Note[]): void {
  localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
}

function requireElement<T extends Element>(selector: string): T {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`notes-app: expected element "${selector}" missing from index.html`);
  return el;
}

const statusEl = requireElement<HTMLParagraphElement>('#status');
const formEl = requireElement<HTMLFormElement>('#add-form');
const noteTextEl = requireElement<HTMLTextAreaElement>('#note-text');
const searchInputEl = requireElement<HTMLInputElement>('#search-input');
const resultsEl = requireElement<HTMLUListElement>('#results');
const notesListEl = requireElement<HTMLUListElement>('#notes-list');

let notes = loadNotes();

function renderNotesList(onDelete: (id: string) => void): void {
  notesListEl.replaceChildren();
  if (notes.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'No notes yet — add one above.';
    notesListEl.append(li);
    return;
  }
  for (const note of notes) {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = note.text;
    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'delete-button';
    deleteButton.textContent = 'Delete';
    deleteButton.addEventListener('click', () => onDelete(note.id));
    li.append(span, deleteButton);
    notesListEl.append(li);
  }
}

function renderResults(results: Array<{ id: string; score: number; text: string }>): void {
  resultsEl.replaceChildren();
  if (results.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'No matches.';
    resultsEl.append(li);
    return;
  }
  for (const result of results) {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = result.text;
    const score = document.createElement('span');
    score.className = 'score';
    score.textContent = result.score.toFixed(3);
    li.append(span, score);
    resultsEl.append(li);
  }
}

async function main(): Promise<void> {
  const index = await createLocalIndex({ name: 'notes-app-example' });

  statusEl.textContent =
    index.executionPath === 'webgpu'
      ? '⚡ WebGPU is accelerating embeddings on this device.'
      : '🐢 WebGPU is unavailable here, so embeddings run on WASM — indexing may be slower, especially for bulk imports.';

  function deleteNote(id: string): void {
    notes = notes.filter((note) => note.id !== id);
    saveNotes(notes);
    renderNotesList(deleteNote);
    void index.remove(id);
  }
  renderNotesList(deleteNote);

  formEl.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = noteTextEl.value.trim();
    if (!text) return;

    const note: Note = { id: crypto.randomUUID(), text };
    notes = [note, ...notes];
    saveNotes(notes);
    renderNotesList(deleteNote);
    noteTextEl.value = '';

    // A single note as the user finishes typing is exactly the low-latency `quick` case —
    // addBatch({mode:'full'}) is for bulk import instead.
    await index.add(note, { mode: 'quick' });
  });

  searchInputEl.addEventListener('input', async () => {
    const query = searchInputEl.value.trim();
    if (!query) {
      resultsEl.replaceChildren();
      return;
    }
    const results = await index.search(query, { topK: 5 });
    renderResults(results);
  });
}

main().catch((error: unknown) => {
  statusEl.textContent = `Failed to start: ${String(error)}`;
  console.error(error);
});
