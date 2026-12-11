/*
 * PDFLokal — core/bug-note.js  (is this 👎 note too bare to act on?)
 * ============================================================================
 * WHY: by 11 Dec, 8 of the 31 thumbs-down notes said only "bug" or "ada bug".
 * Nothing is uploaded, so the note is the whole report, and a note that says
 * only "bug" cannot be fixed or even found. Both thumbs-down doors (the general
 * form, js/v2/feedback-form.js, and the edit pill, js/v2/edit-feedback.js) ask
 * once more when the note is that bare, then send whatever comes back.
 *
 * WHAT COUNTS AS BARE: a note with at least one complaint word ("bug",
 * "error", "rusak", "gak bisa") and nothing else but filler. "ada bug pas
 * edit" is NOT bare ("pas edit" says where), and neither is "lemot" (that is a
 * fact). An EMPTY note is not bare either: a rating with no words is valid by
 * his rule, and asking would turn optional words into required ones.
 *
 * Pure and DOM-free so tests/core can pin it. Never sees anything but the note
 * the person typed.
 */

// Words that only say "something is wrong", in the spellings the notes use.
const COMPLAINT = new Set([
  'bug', 'bugs', 'buggy', 'ngebug', 'ngebag', 'bag', 'bek',
  'error', 'eror', 'erorr', 'errorr', 'err',
  'rusak', 'jelek', 'parah', 'broken', 'gagal',
]);

// Words that carry no detail on their own. "bisa" sits here because
// "gak bisa" with nothing after it does not say what could not be done.
const FILLER = new Set([
  'ada', 'ini', 'itu', 'nya', 'yg', 'yang', 'kok', 'sih', 'deh', 'dong', 'nih',
  'ya', 'yaa', 'yah', 'aja', 'saja', 'banget', 'bgt', 'bngt', 'mulu', 'terus',
  'trs', 'masih', 'lagi', 'udah', 'sudah', 'sangat', 'amat', 'sekali',
  'kak', 'min', 'admin', 'bang', 'gan', 'bro', 'sis',
  'gak', 'ga', 'gk', 'nggak', 'ngga', 'enggak', 'engga', 'tidak', 'tdk', 'g',
  'bisa', 'bs', 'kurang', 'tolong', 'pls', 'please', 'mohon', 'diperbaiki',
  'perbaiki', 'benerin', 'dibenerin', 'fix', 'is', 'it', 'its', 'the', 'a',
  'there', 'not', 'working', 'work', 'doesnt', 'dont', 'many', 'banyak',
  'aplikasi', 'aplikasinya', 'app', 'web', 'webnya', 'website', 'websitenya',
  'pdflokal', 'pdf', 'lokal', 'berfungsi', 'jalan',
]);

// "gak bisa" and "not working" complain with two filler words, so they count
// as a complaint when a negation and one of these meet in the same note.
const NEGATION = new Set(['gak', 'ga', 'gk', 'nggak', 'ngga', 'enggak', 'engga', 'tidak', 'tdk', 'g', 'not', 'doesnt', 'dont']);
const CANNOT = new Set(['bisa', 'bs', 'working', 'work', 'berfungsi', 'jalan']);

/**
 * True when a note says something is wrong and nothing about what.
 * @param {string} note the text exactly as typed
 */
export function isBareBugNote(note) {
  if (typeof note !== 'string') return false;
  const words = note.toLowerCase()
    .replace(/n['’]t\b/g, 'nt')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (words.length === 0 || words.length > 8) return false;
  let complaint = false;
  for (const w of words) {
    if (COMPLAINT.has(w)) { complaint = true; continue; }
    if (!FILLER.has(w)) return false;
  }
  const negated = words.some((w) => NEGATION.has(w)) && words.some((w) => CANNOT.has(w));
  return complaint || negated;
}
