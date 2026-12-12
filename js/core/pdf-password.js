/*
 * PDFLokal — core/pdf-password.js
 * ============================================================================
 * Opening a PDF that needs a USER password (one PDF.js cannot open without it,
 * unlike terkunci.pdf's empty-user-password shape, which opens with no prompt).
 *
 * WHY this file: until 2026-12-12 such a file was refused at the door with
 * "dikunci sandi" (STATE.md "RATIFIED 2026-08-14"). Fauzan asked for a box to
 * type the password instead. PDF.js implements the standard security handler,
 * so with the password it reads, renders and rasterizes these files like any
 * other. pdf-lib still cannot decrypt anything, so the file is an `encrypted`
 * Source from then on, exactly like an owner-locked one: it is drawn, edited
 * and exported as one picture per page (core/export.js addLockedPagePicture).
 *
 * THE PASSWORD STAYS IN MEMORY, ON THIS DEVICE. It is held on the Source as a
 * NON-ENUMERABLE property (setSourcePassword), so nothing that walks a Source's
 * keys (saved-docs serialisation, a clone, a log) can pick it up. It is never
 * written to storage, never sent anywhere, and dies with the tab.
 *
 * Every place that re-opens a Source with PDF.js (rasterizer, text runs, the
 * locked-page export) must use sourceOpenArgs, or that place fails with
 * PasswordException on a file that opened fine.
 *
 * No vendor imports: pdfjsLib is injected, so Node tests drive the real thing.
 */

// The getDocument() argument for these bytes. .slice(): PDF.js may detach the
// buffer it is handed, and callers keep theirs (same guard as core/import.js).
// `password` only when there is one: an absent key and an empty string are not
// the same thing to PDF.js's security handler.
export function pdfOpenArgs(bytes, password = null) {
  const data = bytes.slice ? bytes.slice() : Uint8Array.from(bytes);
  return password != null ? { data, password } : { data };
}

export function sourcePassword(source) {
  return source?.password ?? null;
}

export function sourceOpenArgs(source) {
  return pdfOpenArgs(source.bytes, sourcePassword(source));
}

export function setSourcePassword(source, password) {
  if (!source || password == null) return source;
  Object.defineProperty(source, 'password', {
    value: password, enumerable: false, writable: false, configurable: true,
  });
  return source;
}

export const isPasswordError = (err) => err?.name === 'PasswordException';

// Open `bytes`, asking for a password while PDF.js says one is needed.
//
// `askPassword({ wrong })` → Promise<string|null>. `wrong` is true when the
// last password typed was refused. null means the person gave up: the
// ORIGINAL PasswordException is rethrown, so the caller's existing
// "dikunci sandi" path (failureReason → 'encrypted') stays exactly as it was.
// With no askPassword this is a plain open, error and all.
//
// Resolves { pdf, password } — password is null for a file that needed none.
export async function openPdfAskingPassword(pdfjsLib, bytes, { askPassword = null } = {}) {
  let password = null;
  let firstErr = null;
  for (;;) {
    try {
      const pdf = await pdfjsLib.getDocument(pdfOpenArgs(bytes, password)).promise;
      return { pdf, password };
    } catch (err) {
      if (!isPasswordError(err) || typeof askPassword !== 'function') throw err;
      firstErr = firstErr || err;
      const typed = await askPassword({ wrong: password != null });
      if (typed == null) throw firstErr;
      password = String(typed);
    }
  }
}
