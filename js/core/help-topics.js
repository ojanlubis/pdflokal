/*
 * PDFLokal — core/help-topics.js  (which "how do I" question a note is asking)
 * ============================================================================
 * The feedback form ("Ada masukan?") is the one place in the editor where a
 * stuck person can type a question, so that is where they ask it: from
 * 25 Sep to 11 Dec about eight notes were "how do I" questions (download and
 * where the file went, inserting a photo, making text bigger, moving text,
 * filling a form). The form is anonymous, so a question sent there can never
 * be answered. js/v2/help-hint.js answers it inside the form, as it is typed,
 * from the topic this module picks.
 *
 * PURE AND LOCAL. It reads the note's text in the browser and returns a topic
 * id or null. The note goes nowhere new: nothing here sends, stores or logs it.
 *
 * WHEN IT ANSWERS. A topic word alone is not a question ("downloadnya lama"
 * is a complaint), so a note needs a question cue too: a "?" or a word like
 * cara, gimana, bagaimana, (di)mana. A complaint shaped like "nggak bisa
 * download" also gets the answer; showing where Unduh is costs that person
 * nothing.
 *
 * ORDER MATTERS. The first topic that matches wins, and the order is chosen
 * from real notes: "geser untuk ngelebarin teks" asks how to make text wider,
 * so `ukuran` (which owns lebar) sits before `geser`. `foto` sits before
 * `ukuran` so "cara perbesar foto" is answered about photos.
 *
 * Test strings are written by us, never copied from real feedback: the repo is
 * public and the notes are users' words (tests/core/help-topics.test.mjs).
 */

export const HELP_TOPICS = ['unduh', 'foto', 'ukuran', 'geser', 'isi'];

// "cara", "gimana" and their phone spellings, "bagaimana", "kek mana" /
// "kayak mana", "di mana" / "dimana", "how", "where", or a question mark.
const CUE = /\?|\b(cara(nya)?|gimana|gmn|gmna|gmana|bagaimana|bgmn|mana|how|where)\b/;

const MATCHERS = [
  // Download, save, and "where did the file go".
  ['unduh', /(unduh|download|dwonload|donlod|donlot|downlod|dowload|simpan|nyimpan|nyimpen|save)/],
  // A photo, picture or logo onto the page.
  ['foto', /\b(foto|photo|gambar|picture|image|logo)/],
  // Text size, and making it wider (which the corner handle also does). Not a
  // FILE that is too big: that is Kompres, and a text-size answer would be wrong.
  ['ukuran', /(besar|gede|kecil|ukuran|size|lebar)/, /(kompres|compress|\b\d*\s?[mk]b\b|ukuran (file|pdf)|(file|pdf)(nya)? (terlalu |kebesaran|gede|besar))/],
  // Moving text somewhere else on the page.
  ['geser', /(geser|pindah|mindah|drag)/],
  // Writing on the page: filling a form, typing, adding text.
  ['isi', /(\bisi\b|ngisi|mengisi|isian|formulir|\bform\b|ketik|ngetik|nulis|menulis|tambah (teks|tulisan))/],
];

/** The help topic a feedback note asks about, or null when it asks none. */
export function matchHelpTopic(note) {
  if (typeof note !== 'string') return null;
  const text = note.toLowerCase().replace(/\s+/g, ' ').trim();
  if (text.length < 4 || !CUE.test(text)) return null;
  for (const [topic, re, unless] of MATCHERS) {
    if (re.test(text) && !(unless && unless.test(text))) return topic;
  }
  return null;
}
