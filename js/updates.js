/*
 * PDFLokal — updates.js  (what Ojan changed, for the maker card)
 * ============================================================================
 * The list behind the homepage card (js/v2/maker-card.js): the person behind
 * PDFLokal, and the last three things he fixed or added.
 *
 * FOUNDER RULINGS, 2026-09-23:
 *   - A MODEL WRITES THE ENTRY; FAUZAN APPROVES IT. An entry is shown only when
 *     `approved: true`, and only he flips that. A model adding an entry leaves
 *     it `approved: false` and says so in its report.
 *   - Only changes a USER can feel. Refactors, tests, telemetry: no entry.
 *   - At most three are shown, newest first.
 *   A Claude Code hook reminds every session that commits in app/ to add one.
 *
 * FORMAT: `id` is unique and never reused — it is what a visitor's "already
 * seen" memory stores, so a NEW id is what brings the card back to someone
 * who closed it. `date` is YYYY-MM-DD (WIB). `text` is one or two short lines.
 * Newest at the top.
 *
 * ENGLISH: every entry carries `en`, the same line for /en (the founder's ruling
 * 2026-10-02: /en is the same product, so the card is too). It is a field and not
 * a dictionary key on purpose: entries are append-only data that a hook asks a
 * session to add, and a key per entry would orphan in the dictionaries the day
 * the entry scrolls off the card. tests/core/maker-card.test.mjs fails an entry
 * without one. Plain, short, no em-dash; the tool names the English UI shows
 * (Edit, Download, Sign).
 */
import { getLocale } from './lib/i18n.js';

export const UPDATES = [
  {
    id: '2026-12-11-pdf-ke-word',
    date: '2026-12-11',
    text: 'Baru: PDF bisa jadi Word (beta). Buka PDF-nya, tekan Unduh, pilih Word.',
    en: 'New: PDF to Word (beta). Open your PDF, tap Download, pick Word.',
    approved: true,
  },
  {
    id: '2026-12-11-bisa-juga',
    date: '2026-12-11',
    text: 'Habis buka file, Gabung, Pisah, Kompres dan lainnya langsung ada di atas halaman.',
    en: 'Open a file and Merge, Split, Compress and more sit right above the page.',
    approved: false,
  },
  {
    id: '2026-12-11-kartu-beranda',
    date: '2026-12-11',
    text: 'Edit PDF, Pisah PDF, dan Atur Halaman sekarang langsung ada di beranda.',
    en: 'Edit PDF, Split PDF and Arrange pages are now right on the home page.',
    approved: false,
  },
  {
    id: '2026-11-27-font-sendiri',
    date: '2026-11-27',
    text: 'Bisa pakai font sendiri: pilih + Font sendiri di daftar font. Filenya nggak diunggah.',
    en: 'Use your own font: pick + Your own font in the font list. The file is never uploaded.',
    approved: true, // his "Yes, approve", 2026-11-27
  },
  {
    id: '2026-11-27-edit-like-teks',
    date: '2026-11-27',
    text: 'Hasil Edit sekarang bisa dipindah dan diganti font, ukuran, dan warnanya.',
    en: 'Edited text can now be moved, and its font, size and colour changed.',
    approved: true, // his "Yes, approve", 2026-11-27
  },
  {
    id: '2026-11-12-drop-picture',
    date: '2026-11-12',
    text: 'Gambar yang di-drop sekarang bisa ditaruh di atas halaman, atau jadi halaman baru.',
    en: 'A picture dropped onto a document can now go on top of the page, or become a new page.',
    approved: true, // his "Oke, merge pas CI hijau", 2026-11-12
  },
  {
    id: '2026-11-12-align',
    date: '2026-11-12',
    text: 'Teks dan Edit paragraf sekarang bisa rata kiri, tengah, atau kanan.',
    en: 'Text and Edit paragraphs can now be aligned left, center or right.',
    approved: true, // his "Oke, merge pas CI hijau", 2026-11-12
  },
  {
    id: '2026-11-03-download-where',
    date: '2026-11-03',
    text: 'Habis Unduh, sekarang dikasih tahu filenya ada di mana.',
    en: 'After Download, you now see where the file was saved.',
    approved: true, // his "Yes, the update lines", 2026-11-03
  },
  {
    id: '2026-11-03-edit-leftover',
    date: '2026-11-03',
    text: 'Edit nggak ninggalin tulisan lama di bawah tulisan baru lagi.',
    en: 'Edit no longer leaves the old words showing under the new ones.',
    approved: true, // his "Yes, the update lines", 2026-11-03
  },
  {
    id: '2026-11-03-mixed-width',
    date: '2026-11-03',
    text: 'PDF yang lebar halamannya beda-beda sekarang kebuka pas di layar, nggak kepotong lagi.',
    en: 'A PDF whose pages have different widths now opens fitted to the screen, nothing cut off.',
    approved: true, // his "Yes, the update lines", 2026-11-03
  },
  {
    id: '2026-10-28-scan-font',
    date: '2026-10-28',
    text: 'Edit di PDF hasil scan sekarang ikut jenis huruf suratnya, kolom formulir tetap rapi.',
    en: 'Edit on a scanned PDF now keeps the letter\'s typeface, and form columns stay aligned.',
    approved: true, // his "ok gas", 2026-11-03
  },
  {
    id: '2026-10-28-scan-offer',
    date: '2026-10-28',
    text: 'Edit di halaman hasil scan nggak nanya terus tiap kamu tap. Sekali "Nanti aja", cukup.',
    en: 'Edit on a scanned page stops asking on every tap. One "Not now" is enough.',
    approved: true, // his "ok gas", 2026-11-03
  },
  {
    id: '2026-10-23-gambar',
    date: '2026-10-23',
    text: 'Di laptop/PC sekarang bisa tempel gambar di halaman (file atau Ctrl+V). Di HP menyusul.',
    en: 'On a computer you can now put an image on the page (file or Ctrl+V). Phones next.',
    approved: true, // his handover, decisions 2026-10-23 13:20
  },
  {
    id: '2026-10-23-simpan-editan',
    date: '2026-10-23',
    text: 'Editan sekarang tersimpan otomatis di browser ini. Tab ketutup? Buka lagi, lanjut.',
    en: 'Your edits now save automatically in this browser. Closed the tab? Open it and carry on.',
    approved: true, // his handover, decisions 2026-10-23 13:20
  },
  {
    id: '2026-10-23-bikin-qr',
    date: '2026-10-23',
    text: 'Baru: Bikin QR Code dari link, gratis. Tempel link-nya, unduh QR-nya.', // his ok 2026-10-23
    en: 'New: make a QR Code from a link, free. Paste the link, download the QR.',
    approved: true,
  },
  {
    id: '2026-10-11-unduh-sama-layar',
    date: '2026-10-11',
    text: 'Hasil Unduh sekarang sama kayak di layar, tulisan dan Tip-Ex nggak turun lagi.',
    en: 'Your download now matches the screen: text and Tip-Ex no longer shift down.',
    approved: true, // Fauzan, 2026-10-11
  },
  {
    id: '2026-10-11-putar-semua',
    date: '2026-10-11',
    text: 'Putar halaman sekarang ikut muter teks dan TTD di atasnya.',
    en: 'Turning a page now turns the text and signatures on it too.',
    approved: true, // Fauzan, 2026-10-11
  },
  {
    id: '2026-10-11-foto-pas',
    date: '2026-10-11',
    text: 'Foto dari HP langsung pas di layar, dan PDF-nya nggak bawa lokasi GPS foto lagi.',
    en: "A phone photo opens fitted to the screen, and its PDF no longer carries the photo's GPS.",
    approved: true, // Fauzan, 2026-10-11
  },
  {
    id: '2026-10-11-ganti-aman',
    date: '2026-10-11',
    text: 'Kalau file baru gagal dibuka, dokumen yang lagi kamu edit tetap aman.',
    en: "If a new file fails to open, the document you're editing stays.",
    approved: true, // Fauzan, 2026-10-11
  },
  {
    id: '2026-10-07-paste-dari-luar',
    date: '2026-10-07',
    text: 'Sekarang kamu bisa paste gambar atau teks dari aplikasi lain ke halaman pakai Ctrl+V.',
    en: 'You can now paste an image or text from another app onto the page with Ctrl+V.',
    approved: true, // Fauzan, 2026-10-07
  },
  {
    id: '2026-10-07-zoom-keyboard',
    date: '2026-10-07',
    text: 'Ctrl+plus dan Ctrl+minus nge-zoom halaman PDF-nya. Tahan spasi sambil drag buat geser.',
    en: 'Ctrl+plus and Ctrl+minus zoom the PDF page. Hold Space and drag to move around.',
    approved: true, // Fauzan, 2026-10-07
  },
  {
    id: '2026-10-07-ctrl-s-unduh',
    date: '2026-10-07',
    text: 'Ctrl+S langsung buka Unduh.',
    en: 'Ctrl+S opens Download.',
    approved: true, // Fauzan, 2026-10-07
  },
  {
    id: '2026-10-06-tinggalkan-tab',
    date: '2026-10-06',
    text: 'Browser sekarang ngingetin kamu kalau mau nutup tab sebelum editan diunduh.',
    en: "Your browser now warns you before closing a tab with edits you haven't downloaded.",
    approved: true, // Fauzan, 2026-10-06
  },
  {
    id: '2026-10-06-copy-paste',
    date: '2026-10-06',
    text: 'Sekarang kamu bisa copy-paste teks, tip-ex, dan tanda tangan pakai Ctrl+C dan Ctrl+V.',
    en: 'You can now copy and paste text, whiteout and signatures with Ctrl+C and Ctrl+V.',
    approved: true, // Fauzan, 2026-10-06
  },
  {
    id: '2026-10-06-ctrl-b-i',
    date: '2026-10-06',
    text: 'Ctrl+B dan Ctrl+I sekarang bikin teks tebal dan miring.',
    en: 'Ctrl+B and Ctrl+I now make text bold and italic.',
    approved: true, // Fauzan, 2026-10-06
  },
  {
    id: '2026-10-02-hapus-tulisan-asli',
    date: '2026-10-02',
    text: 'Sekarang kamu bisa hapus tulisan asli PDF: nyalain Hapus, terus tap barisnya.',
    en: "You can now delete the PDF's own text: turn on Delete, then tap the line.",
    approved: true, // Fauzan, 2026-10-02
  },
  {
    id: '2026-10-02-gabung-cek-awal',
    date: '2026-10-02',
    text: 'Gabung PDF sekarang ngasih tahu dari awal kalau ada file yang nggak bisa digabung.',
    en: "Merge now tells you right away when a file can't be merged.",
    approved: true, // Fauzan, 2026-10-02
  },
  {
    id: '2026-10-02-unduh-coba-ulang',
    date: '2026-10-02',
    text: 'Unduh nggak gagal lagi cuma karena sinyal putus sebentar.',
    en: 'Download no longer fails just because the signal dropped for a moment.',
    approved: true, // Fauzan, 2026-10-02
  },
  {
    id: '2026-10-02-kelola-keyboard',
    date: '2026-10-02',
    text: 'Tombol Putar, Ekstrak, dan Hapus Halaman di Kelola Halaman sekarang bisa pakai keyboard.',
    en: 'In Manage Pages, Rotate, Extract and Delete Pages can now be reached with the keyboard.',
    approved: true, // Fauzan, 2026-10-02
  },
  {
    id: '2026-10-02-bahasa-browser',
    date: '2026-10-02',
    text: 'PDFLokal sekarang otomatis terbuka dalam bahasa browser-mu.',
    en: 'PDFLokal now opens in your browser language.',
    approved: true, // Fauzan, 2026-10-02: approved as is
  },
  {
    id: '2026-10-01-edit-paragraf',
    date: '2026-10-01',
    text: 'Sekarang kamu bisa edit satu paragraf sekaligus.',
    en: 'You can now edit a whole paragraph at once.',
    approved: true,
  },
  {
    id: '2026-10-01-english',
    date: '2026-10-01',
    text: 'PDFLokal sekarang ada versi bahasa Inggris.',
    en: 'PDFLokal now has an English version.',
    approved: true,
  },
  {
    id: '2026-10-01-edit-sama-persis',
    date: '2026-10-01',
    text: 'Teks yang kamu edit sekarang tampil persis sama dengan hasil unduhannya.',
    en: 'The text you edit now looks exactly like it does in the downloaded file.',
    approved: true,
  },
  {
    id: '2026-10-01-edit-isian',
    date: '2026-10-01',
    text: 'Tools Edit sekarang bisa mendeteksi formulir dan list, supaya editnya lebih pas',
    en: 'The Edit tool now detects forms and lists, so edits fit better.',
    approved: true,
  },
  {
    id: '2026-10-01-ukuran-bebas',
    date: '2026-10-01',
    text: 'Ukuran huruf Teks sekarang bisa kamu ketik sendiri, sekecil 1.',
    en: 'You can now type your own Text font size, as small as 1.',
    approved: true,
  },
  {
    id: '2026-09-23-teks-titik',
    date: '2026-09-23',
    text: 'Teks hasil Edit nggak lagi jadi titik-titik saat file diunduh.',
    en: 'Edited text no longer turns into dots when the file is downloaded.',
    approved: true,
  },
  {
    id: '2026-09-22-scan-nyatu',
    date: '2026-09-22',
    text: 'Edit di dokumen hasil scan sekarang ikut warna kertas dan bentuk hurufnya.',
    en: 'Edits on scanned documents now match the paper color and the lettering.',
    approved: true,
  },
  {
    id: '2026-09-21-unduh-hp',
    date: '2026-09-21',
    text: 'Tombol Unduh yang kadang nggak bisa ditekan di HP udah beres.',
    en: 'The Download button that sometimes could not be tapped on phones is fixed.',
    approved: true,
  },
];

// The entry's line in the page's language: English on /en when it has one, else
// the Indonesian (never blank).
export function updateText(u, locale = getLocale()) {
  return locale === 'en' && u.en ? u.en : u.text;
}

// What the card shows: approved only, newest first, at most `max`.
export function shownUpdates(list = UPDATES, max = 3) {
  return list
    .filter((u) => u && u.approved === true && u.id && u.date && u.text)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, max);
}
