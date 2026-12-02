export interface Note {
  id: number;
  title: string;
  body: string;
}

const notes: Note[] = [];

export function addNote(title: string, body: string): Note {
  const note = { id: notes.length + 1, title, body };
  notes.push(note);
  return note;
}

export function listNotes(): Note[] {
  return [...notes];
}
