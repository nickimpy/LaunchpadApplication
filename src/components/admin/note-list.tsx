"use client";

import { useActionState, useState, useTransition } from "react";
import { Alert, SubmitButton } from "@/components/forms";
import { formatDateTime } from "@/utils/dates";

// Staff notes list shared by Foundations and LiftOff profiles: each note can
// be edited or removed by its author (or a super admin). Removal is soft and
// the earlier text is kept in the audit log — see the note actions.

type State = { success?: string; error?: string };

export type NoteView = {
  id: string;
  body: string;
  author: string;
  createdAt: string;
  editedAt: string | null;
  canEdit: boolean;
};

const link = "font-bold text-teal-dark underline disabled:opacity-60";

function NoteItem({
  note,
  update,
  remove,
}: {
  note: NoteView;
  update: (noteId: string, prev: State, fd: FormData) => Promise<State>;
  remove: (noteId: string) => Promise<State>;
}) {
  const [editing, setEditing] = useState(false);
  const [state, action] = useActionState(async (prev: State, fd: FormData) => {
    const r = await update(note.id, prev, fd);
    if (r.success) setEditing(false);
    return r;
  }, {});
  const [removing, start] = useTransition();
  const [removeState, setRemoveState] = useState<State>({});

  return (
    <li className="rounded-md border border-grey-tint2 px-3 py-3">
      {(state.error || removeState.error) && <Alert tone="error">{state.error || removeState.error}</Alert>}
      {editing ? (
        <form action={action}>
          <label className="sr-only" htmlFor={`note-${note.id}`}>
            Edit note
          </label>
          <textarea
            id={`note-${note.id}`}
            name="body"
            rows={4}
            defaultValue={note.body}
            required
            className="mb-3 block w-full rounded-md border border-grey-tint1 bg-white px-3 py-3 text-base"
          />
          <span className="flex items-center gap-3">
            <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
            <button type="button" className={`${link} text-xs`} onClick={() => setEditing(false)}>
              Cancel
            </button>
          </span>
        </form>
      ) : (
        <p className="whitespace-pre-line">{note.body}</p>
      )}
      <p className="mt-1 text-xs text-grey">
        {note.author} · {formatDateTime(note.createdAt)}
        {note.editedAt && <span title={`Edited ${formatDateTime(note.editedAt)}`}> · edited</span>}
        {note.canEdit && !editing && (
          <>
            {" · "}
            <button type="button" className={link} onClick={() => setEditing(true)}>
              Edit
            </button>
            {" · "}
            <button
              type="button"
              className={link}
              disabled={removing}
              onClick={() => {
                if (!window.confirm("Remove this note? It disappears from the profile (a copy is kept in the audit log).")) return;
                start(async () => setRemoveState(await remove(note.id)));
              }}
            >
              {removing ? "Removing…" : "Remove"}
            </button>
          </>
        )}
      </p>
    </li>
  );
}

export function NoteList({
  notes,
  update,
  remove,
}: {
  notes: NoteView[];
  update: (noteId: string, prev: State, fd: FormData) => Promise<State>;
  remove: (noteId: string) => Promise<State>;
}) {
  if (notes.length === 0) return <p className="text-xs">No notes yet.</p>;
  return (
    <ul className="space-y-3">
      {notes.map((n) => (
        <NoteItem key={n.id} note={n} update={update} remove={remove} />
      ))}
    </ul>
  );
}
