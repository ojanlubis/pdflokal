/*
 * PDFLokal — locales/id.js  (Bahasa Indonesia, the SOURCE language)
 * ============================================================================
 * The master dictionary, and the fallback every other locale resolves through
 * (js/lib/i18n.js). Copy changes here first; en.js follows.
 *
 * SHAPE: nested objects, dotted keys ('toast.armText'). A value is a string
 * with {slots} for the variable parts, an array of strings (step lists), or a
 * plural object { one, other } picked by vars.count. Indonesian has no plural
 * forms, so here a plural key is still a plain string.
 *
 * TONE: informal "kamu". No em-dashes (CLAUDE.md). English tech terms are fine
 * in step-by-step instructions.
 *
 * Every string below equals the literal that was in the code before it moved
 * here; tests/core/fixtures/i18n-id-baseline.json pins that. Every key here
 * must be read by a t() call (tests/core/i18n.test.mjs).
 */
export default {
  number: {
    decimal: ',',
  },

  // Page slot label (alt text) and the page-count progress line
  page: { short: 'Hal {n}' },
  loading: { count: '{n} dari {total} file' },

  // Gambar (insert a picture) toolbar button. Final 2026-10-23, the seat's call under his handover (decisions 2026-10-23 13:20).
  tools: {
    gambar: 'Gambar',
    gambarTip: 'Tambah gambar ke halaman',
  },

  // Signature bar above the page
  sigBar: {
    signatureSelected: 'Tanda tangan terpilih',
    pictureSelected: 'Gambar terpilih',
    armed: 'Ketuk halaman buat menaruhnya', // TODO(copy): draft 2026-12-11, was "Pilih tempat untuk menempatkan"
  },

  // The home screen's "see all tools" toggle
  landing: {
    hideTools: 'Sembunyikan',
    showTools: 'Lihat semua alat',
  },

  // Editor toasts (js/v2/app.js)
  toast: {
    armText: 'Pilih tempat untuk menulis',
    armWhiteout: 'Seret di halaman untuk menutup teks',
    armSignature: 'Ketuk halaman buat menaruh tanda tangan', // TODO(copy): draft 2026-12-11
    armEdit: 'Edit teks asli. Tap tulisan yang mau kamu ubah',
    fontNotFont: 'File ini bukan font. Pilih file .ttf atau .otf',
    fontNoEmbed: 'Lisensi font ini melarang dipakai di PDF',
    fontCollection: 'File .ttc berisi beberapa font. Pilih satu file .ttf atau .otf',
    fontTooBig: 'Font ini terlalu besar, maksimal 15 MB',
    armEditShort: 'Tap tulisan yang mau diubah',
    missedText: 'Nggak kena tulisan, tap tepat di teksnya ya',
    // The Edit tool's limits, said at the moment the person hits them. His
    // wording, approved 2026-10-03.
    notText: 'Nggak ada teks di situ. Kalau gambar, pakai Tip-Ex.',
    lineNoWrap: 'Baris ini nggak bisa turun, jadi melebar ke samping.',
    armEditLocked: 'PDF ini dikunci, jadi hasil editnya diunduh sebagai gambar per halaman.', // TODO(copy): draft 2026-12-11, his words pending
    armEditSigned: 'Ada meterai/TTD digital. Kalau diedit, jadi nggak sah.',
    charRefused: '"{ch}" nggak bisa ditulis, font-nya nggak punya.',
    noReadableText: 'Nggak ada tulisan yang kebaca',
    scanFailed: 'Gagal scan, coba lagi ya',
    scanNotEditable: 'Halaman ini hasil scan/foto, teksnya belum bisa diedit',
    pickObject: 'Pilih objek yang mau dihapus',
    preparing: 'Sebentar, lagi disiapkan',
    fontSubstituteResult: 'Sebagian teks memakai font pengganti yang mirip di file hasil',
    fontSubstituteChar: 'Font aslinya nggak bisa dipakai, diganti yang mirip.',
    // Rung D, the whole-paragraph edit: said once at commit, when the grown paragraph
    // now overlaps the text below it. His wording (2026-10-01). There is no page-bottom
    // refusal: a paragraph may leave the page, and the editor shows it leaving.
    blockGrew: 'Paragrafnya jadi lebih panjang dari sebelumnya, sekarang numpuk sama tulisan di bawahnya.',
    extractDone: 'Selesai! {count} halaman diekstrak jadi PDF baru',
    extractFailed: 'Waduh, gagal mengekstrak. Coba sekali lagi ya',
    signatureReplaced: 'Tanda tangan diganti',
    signatureCopied: 'Oke, ditaruh di {count} halaman lainnya juga',
    stillLoading: 'Sebentar ya, file sebelumnya masih dimuat',
    pickFile: 'Pilih file PDF atau gambar ya',
    tooBig: '"{name}" terlalu besar (maks 100MB)',
    lockedReadOnly: 'PDF ini terkunci, bisa dibaca dan diedit, tapi hasil editnya jadi gambar per halaman', // TODO(copy): draft 2026-12-11
    openLocked: 'File itu dikunci sandi, jadi belum dibuka', // TODO(copy): draft 2026-12-12, shown after Batal on the password box
    openFailedOne: 'File itu nggak bisa dibuka, mungkin kosong atau rusak',
    openFailedAll: 'Nggak ada file yang bisa dibuka, mungkin kosong atau rusak',
    openFailed: 'Gagal membuka file',
    skipped: '{count} file dilewati, kosong atau rusak',
    mergeBlocked: 'PDF yang terbuka ini nggak bisa digabung dengan file lain',
    merged: 'Digabung jadi satu, sekarang {count} halaman', // TODO(copy): draft 2026-12-11, was "Dijepit"
    addMoreFiles: 'Tambah file lainnya lewat menu File di kiri atas',
  },

  // Unduh sheet (js/v2/download-sheet.js)
  sheet: {
    fail: {
      retry: 'Waduh, gagal membuat file. Coba sekali lagi ya',
      encrypted: 'PDF ini terkunci, jadi nggak bisa disimpan ulang',
      corrupt: 'File PDF ini rusak, jadi nggak bisa dibuat ulang',
      unsupported: 'Ada huruf yang nggak bisa disimpan. Cek teks yang kamu tulis ya',
      unknown: 'Waduh, gagal membuat file',
    },
    signedNote: 'Dokumen ini punya meterai atau tanda tangan digital. Kalau disimpan dari sini, segelnya rusak dan dokumen bisa gagal diverifikasi. File aslimu nggak berubah.',
    // Shown beside signedNote when a Tip-Ex (or an Edit/Hapus whose cut fell back
    // to a cover) is painted over text that stays in the PDF. PDF format only.
    // A locked source is written as pictures (core/export.js addLockedPagePicture).
    // TODO(copy): draft 2026-12-11, his words pending.
    lockedNote: 'PDF ini terkunci, jadi halamannya disimpan sebagai gambar. Teksnya nggak bisa diblok atau dicari.',
    coveredNote: 'Yang ditutup masih ada di file. Buat isi rahasia, unduh sebagai Gambar.',
    auto: 'Otomatis',
    compressFailed: 'Kompres gagal, pakai ukuran asli ya',
    meta: '{name}.pdf · {count} hal',
    pagesAll: '{count} halaman',
    pagesPicked: '{count} dipilih',
    stamp: { optimal: 'Sudah optimal' },
    progress: {
      search: 'Mencari ukuran yang pas… (percobaan {pass})',
      images: 'Menyiapkan gambar {done}/{total}…',
      zip: 'Membungkus jadi ZIP…',
      wordStart: 'Menyiapkan Word…',
      word: 'Mengubah ke Word {done}/{total}…',
    },
    // The Ukuran row: a label and a small line under it
    size: {
      original: 'Asli',
      medium: 'Sedang',
      small: 'Kecil',
      compress: 'Kompres', // was 'Compress'; Kompres everywhere else (UI/UX pass 2026-12-11, draft)
      smaller: 'file lebih kecil',
      calculating: 'menghitung…',
      optimal: 'file sudah optimal',
      saved: 'hemat {pct}%',
    },
    // The big button and the line under it
    cta: {
      pdf: 'Unduh PDF',
      pages: '({count} hal.)',
      imageOne: 'Unduh 1 Gambar',
      imageZip: 'Unduh {count} Gambar · ZIP',
      word: 'Unduh Word',
    },
    sub: {
      missed: 'paling kecil yang bisa: {size}, belum masuk {cap}. Coba buang halaman yang nggak perlu.',
      fits: '{size}, muat di bawah {cap}',
      saved: 'hemat {pct}% dari {size}',
      alreadySmallest: 'udah paling kecil, nggak bisa dikompres lagi tanpa merusak',
      originalSize: 'ukuran asli',
      word: 'Masih beta. Kalau hasilnya berantakan, kabarin lewat Ada masukan ya.',
    },
    // PDF→Word (2026-12-11, open beta). Copy approved by Ojan ("Oke, deploy", 2026-12-11).
    word: {
      tooManyPages: 'Kebanyakan halaman buat perangkat ini (maks {max}). Pilih sebagian halaman dulu.',
      tooLarge: 'File-nya kebesaran buat diubah ke Word di perangkat ini. Coba pilih sebagian halaman.',
    },
    toast: {
      zipDone: 'Selesai! {count} gambar dibungkus jadi satu ZIP',
      wordDone: 'Udah jadi Word',
      // Where the downloaded file went (founder-approved 2026-11-03). iOS saves
      // an <a download> into the Files app, everywhere else into Downloads.
      savedTo: 'File-nya ada di folder Download.',
      savedToIos: 'File-nya ada di app File, folder Unduhan.',
    },
  },

  // Dropzone + Kelola Halaman wording by the user's job (js/v2/intent-copy.js)
  intent: {
    gabung: {
      dzTitle: 'Seret semua PDF yang mau digabung',
      dzHint: 'Boleh banyak file sekaligus, urutannya bisa diatur setelah ini',
      pmTitle: 'Atur Urutan',
      pmHint: 'Tahan lalu geser buat mengurutkan · buang halaman yang nggak perlu',
    },
    split: {
      dzTitle: 'Seret PDF yang mau dipisah',
      dzHint: 'Habis ini kamu tinggal centang halaman yang mau diambil',
      pmTitle: 'Pilih Halaman',
      pmHint: 'Centang halaman yang mau dipisah jadi file PDF baru',
      extract: 'Pisah',
    },
    halaman: {
      dzTitle: 'Seret PDF yang halamannya mau dirapikan',
      dzHint: 'Buang halaman kosong, urutkan ulang, putar yang miring',
      pmTitle: 'Kelola Halaman',
      pmHint: 'Centang halaman yang mau dibuang',
    },
    kompres: {
      dzTitle: 'Seret PDF yang mau dikompres',
      dzHint: 'Ukuran hasilnya kelihatan dulu sebelum kamu unduh',
    },
    ttd: {
      dzTitle: 'Seret PDF yang mau ditandatangani',
      dzHint: 'Habis ini kamu bisa gambar tanda tangan, atau pakai fotonya',
    },
    paraf: {
      dzTitle: 'Seret PDF yang mau diparaf',
      dzHint: 'Paraf bisa disalin ke semua halaman sekaligus',
    },
    teks: {
      dzTitle: 'Seret PDF yang mau ditambahi teks',
      dzHint: 'Ketuk di mana pun di halaman untuk mulai menulis',
    },
    tipex: {
      dzTitle: 'Seret PDF yang tulisannya mau ditutup',
      dzHint: 'Seret di atas bagian yang salah, seperti tip-ex di kertas',
    },
    gambar: {
      dzTitle: 'Seret PDF yang mau diubah jadi gambar',
      dzHint: 'Tiap halaman jadi satu file JPG atau PNG',
    },
    foto: {
      dzTitle: 'Seret foto yang mau dijadikan PDF',
      dzHint: 'Boleh banyak sekaligus, urutannya bisa diatur setelah ini',
      pmTitle: 'Atur Urutan',
      pmHint: 'Tahan lalu geser buat mengurutkan · putar foto yang miring',
    },
  },

  // Install chip + card (js/v2/install-prompt.js)
  install: {
    // {where} = device word (device.*), {screen} = where the icon lands (screen.*).
    // Slots, never spliced fragments: word order differs by language.
    chip: 'Install PDFLokal di {where}',
    cardTitle: 'Install PDFLokal di {where}',
    cardSub: 'Biar besok nggak usah nyari lagi, langsung ada di {screen}, tetap jalan walau lagi offline.',
    device: { mobile: 'hapemu', desktop: 'komputermu' },
    screen: { mobile: 'layar HP', desktop: 'desktop' },
    // hl= of the official browser help pages we link to
    guideLang: 'id',
    ios: {
      title: 'Caranya di iPhone/iPad:',
      steps: [
        'Tap ikon Share (kotak dengan panah ke atas) di bawah.',
        'Scroll ke bawah, tap “Add to Home Screen”.',
        'Tap “Add” di kanan atas.',
      ],
    },
    androidFirefox: {
      title: 'Caranya di Firefox:',
      steps: [
        'Tap menu titik-tiga di kanan atas.',
        'Pilih “Install”.',
      ],
    },
    androidSamsung: {
      title: 'Caranya di Samsung Internet:',
      steps: [
        'Tap menu di bawah.',
        'Pilih “Add page to” → “Home screen”.',
      ],
    },
    androidChrome: {
      title: 'Caranya di Chrome:',
      steps: [
        'Tap menu titik-tiga di kanan address bar.',
        'Pilih “Add to Home screen”.',
        'Tap “Install”.',
      ],
    },
    desktopChromium: {
      title: 'Caranya di Chrome/Edge:',
      steps: [
        'Klik ikon Install (layar kecil dengan panah) di ujung kanan address bar, kalau ada.',
        'Atau: menu titik-tiga → “Cast, save, and share” → “Install page as app…”.',
        'Klik “Install”.',
      ],
    },
    desktopSafari: {
      title: 'Caranya di Safari (Mac):',
      steps: [
        'Dari menu “File”, pilih “Add to Dock”.',
        'Klik “Add”.',
      ],
    },
    fallback: {
      title: 'Biar gampang dibuka lagi:',
      steps: [
        'Tekan Ctrl+D (atau ⌘D) buat bookmark halaman ini.',
        'Atau buka pdflokal.id lewat Chrome/Edge buat install jadi app.',
      ],
    },
  },

  // The 👍/👎 pill after the first edit (js/v2/edit-feedback.js)
  editFeedback: {
    ask: 'Gimana hasil editnya?',
    up: 'Bagus',
    down: 'Kurang pas',
    thanks: 'Makasi masukannyaa, ngebantu banget 🙏',
    noteQuestion: 'Apa yang kurang pas?',
    notePlaceholder: 'isi feedback biar kita bisa improve',
    noteLabel: 'Ceritakan apa yang kurang pas',
    askTitle: 'Boleh minta dua potongan ini?',
    askSub: 'Sebelum dan sesudahnya, biar bisa dicek fiturnya kurang di mana. Nggak ada isi file lain.',
    cropBefore: 'Asli',
    cropAfter: 'Hasil',
    skip: 'Nggak usah',
    send: 'Kirim',
  },

  // Signature dialog (js/v2/signature-modal.js)
  sig: {
    pickImage: 'Pilih file gambar ya',
    readFailed: 'Gagal membaca gambar',
    drawFirst: 'Gambar tanda tanganmu dulu ya',
    uploadFirst: 'Upload gambar tanda tanganmu dulu ya',
    empty: 'Tanda tangan kosong',
  },

  // The share card, offline notice and stamps (js/v2/celebrate.js)
  celebrate: {
    shareText: 'Eh coba deh pdflokal.id, bisa edit + tanda tangan PDF langsung di HP. Gratis, dan filenya nggak diupload ke mana-mana.',
    stampOffline: 'Tetap jalan',
    stampDone: 'Beres ✓',
    offlineToast: 'Internet putus. Tenang, semuanya jalan di HP-mu, bukan di server.',
    neverToast: 'Oke, nggak bakal muncul lagi',
    copiedToast: 'Udah disalin, tinggal kirim ke temanmu',
  },

  // Play Store vote card (js/v2/playstore-vote.js)
  playstore: {
    thanksNo: 'Oke, makasih masukannya!',
    thanksLater: 'Sip, makasih ya!',
  },

  // Text format bar (js/v2/format-bar.js), aria-labels and the colour input's tooltip
  format: {
    font: 'Jenis huruf',
    size: 'Ukuran huruf',
    bold: 'Tebal',
    italic: 'Miring',
    color: 'Warna {color}',
    moreColors: 'Warna lainnya',
    align: 'Rata paragraf',
    alignLeft: 'Rata kiri',
    alignCenter: 'Rata tengah',
    alignRight: 'Rata kanan',
    alignJustify: 'Rata kiri-kanan',
    addFont: '+ Font sendiri…',
  },

  // Kelola Halaman sheet (js/v2/page-manager.js)
  pm: {
    page: 'Halaman {n}',
    // The per-page strip (js/v2/page-strip.js). rotate/delete reuse the bulk bar's
    // own words ("Putar", "Hapus Halaman"); moveUp/moveDown are new.
    moveUp: 'Pindah ke atas',
    moveDown: 'Pindah ke bawah',
    rotate: 'Putar',
    delete: 'Hapus Halaman',
    use: 'Pakai ({n})',
    selected: '{count} dipilih',
    // The [+] tile at the end of the grid (merge more files from the sheet).
    add: 'Tambah PDF',
    deleted: '{count} halaman dihapus. Salah? Tinggal Urungkan', // the button is "Urungkan" (UI/UX pass 2026-12-11)
  },

  // "Samakan lebar" (js/v2/even-widths.js, page-manager.js), the seat's copy
  // for the founder's rulings of 2026-11-03; the dialog body is his own words.
  even: {
    title: 'Lebar halamannya beda-beda',
    body: 'Ukuran lebar halaman beda-beda. Mau disamakan? Lebarnya akan mengikuti halaman pertama semua. Isi halaman ikut menyesuaikan.',
    go: 'Samakan lebar',
    later: 'Nanti aja',
    done: 'Lebar halaman sudah disamakan.',
    restore: 'Kembalikan',
    rowMixed: 'Lebar halaman beda-beda',
    rowEvenOut: 'Samakan',
    rowEvened: 'Lebar halaman sudah disamakan',
  },

  // The "Bisa juga" strip when a file opens (js/v2/aware-card.js). DRAFT copy by the seat, 2026-12-11,
  // awaiting Ojan's approval (EXCLUDE 2); labels follow the homepage cards, shortened to fit a phone.
  aware: {
    label: 'Bisa juga:',
    halaman: 'Atur Halaman',
    pisah: 'Pisah',
    gabung: 'Gabung',
    kompres: 'Kompres',
    ttd: 'Tanda Tangan',
    gambar: 'Jadi Gambar',
    close: 'Tutup',
  },

  // The answer to a "how do I" note in the feedback form (js/v2/help-hint.js).
  // TODO(copy): every string here is a DRAFT for Fauzan. `unduh` is followed by
  // sheet.toast.savedTo (or savedToIos), his existing line, so it is not repeated.
  help: {
    unduh: 'Tekan Unduh di kanan atas, lalu pilih formatnya.',
    foto: 'Pilih fotonya, lalu tap di halaman tempat foto itu mau ditaruh.',
    ukuran: 'Tap teksnya, lalu tarik titik di pojok kanan bawahnya.',
    geser: 'Tarik teksnya ke tempat yang kamu mau.',
    isi: 'Pilih Teks di atas, lalu tap di tempat yang mau diisi.',
    act: {
      unduh: 'Unduh',
      foto: 'Pilih foto',
      isi: 'Pakai Teks',
    },
  },

  // The bug-report card (js/v2/bug-report-prompt.js): the founder's own words
  // The second ask on a thumbs-down note that says only "bug"
  // (js/core/bug-note.js; js/v2/feedback-form.js and js/v2/edit-feedback.js).
  // TODO(copy): drafts, his to rewrite.
  bugNote: {
    ask: 'Biar bisa kita benerin: tadi lagi ngapain, terus apa yang salah?',
    example: 'Misalnya: pas unduh, tulisannya geser ke bawah.',
    sendAnyway: 'Atau tekan Kirim lagi buat kirim apa adanya.',
  },

  bugPrompt: {
    small: 'Halo user PDFLokal',
    big: 'Kabarin kalo ada bug yaa, di sini',
  },

  // The feature vote card (js/v2/feature-vote.js, v2 2026-10-06). Every word on it
  // is here; the markup in index.html is a skeleton. Strings marked
  // DRAFT-APPROVED-BY-HIM are his, verbatim (his spelling and line breaks, do not
  // "fix"). Every other string is a DRAFT: the seat wrote it through the
  // copywriting skill, reference/vote-v2-copy-draft-2026-10-06.md, and he edits.
  featureVote: {
    // DRAFT-APPROVED-BY-HIM (step 1, his words verbatim, 2026-10-06 evening: spelling and
    // lowercase are his; the header he typed "PDF Lokal", the brand is written PDFLokal)
    inviteTitle: 'Voting Fitur PDFLokal',
    invite: 'Halo guyss. Mau bikin fitur baru tp bingung apaan. Bantu voting doong. terimakasii',
    start: 'Pilih fitur', // DRAFT
    later: 'Nanti aja', // DRAFT
    title: 'Fitur apa yang kamu butuh?', // DRAFT
    hint: 'Pilih maksimal 3', // DRAFT
    picked: '{n} dari {max} dipilih', // DRAFT
    idea: 'Belum ada di sini? Tulis aja', // DRAFT
    send: 'Kirim pilihan', // DRAFT
    failed: 'Pilihanmu belum terkirim. Coba lagi ya.', // DRAFT: shown when the ballot was refused or could not reach the server
    // DRAFT-APPROVED-BY-HIM (the after-vote line: thanks AND the promise to tell them here)
    thanks: 'Makasi votingnyaa. Kalo udah jadi nnti dikabarin di sini yaa',
    top: 'Paling banyak dipilih:', // DRAFT
    close: 'Tutup', // DRAFT
    // DRAFT-APPROVED-BY-HIM (round 2, 2026-10-23: the founder's own words, final)
    badgeWip: 'Lagi dikerjakan',
    // DRAFT-APPROVED-BY-HIM (round 2, 2026-10-23: his word, for an option that is done; FEATURE_STATUS in js/core/features.js)
    badgeShipped: 'Done',
    // DRAFT: the maker card's one line when a feature this person voted for has shipped (js/core/features.js SHIPPED); the wording is the one he gave the seat on 2026-10-06, not yet read as a card
    shipped: '{feature} udah jadi nih. Kamu salah satu yang milih ini, makasii',
    // DRAFT: one label per feature, IN THE ORDER of FEATURES (js/core/features.js)
    labels: [
      'PDF ke Word',
      'PDF ke Excel',
      'Simpan editan buat dilanjut nanti',
      'Kunci dan buka PDF yang pakai password',
      'Isi formulir PDF',
      'Scan dokumen pakai kamera HP',
      'Tempel gambar atau logo',
      'Tambah watermark',
      'Proses banyak file sekaligus', // final 2026-10-23, the seat under his handover
    ],
  },

  // Page placeholder before a page is rendered (js/render/page-view.js)
  render: { loading: 'memuat…' },

  // Month abbreviations on the maker card's "Latest updates" list (js/v2/maker-card.js)
  maker: {
    months: ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'],
  },

  // Dark-mode toggle's aria-label and tooltip (js/theme.js)
  theme: {
    toLight: 'Ganti ke mode terang',
    toDark: 'Ganti ke mode gelap',
  },

  // "Simpan editan" (js/v2/saved-docs-ui.js, js/v2/saved-session.js, app.js).
  // Final 2026-10-23: the seat's copy pass under his handover (decisions 2026-10-23 13:20).
  saved: {
    menuSave: 'Simpan editan',
    menuSaveTip: 'Simpan di browser ini, biar bisa dibuka lagi',
    menuList: 'Editan tersimpan',
    menuListTip: 'Buka atau hapus editan yang kamu simpan',
    saved: 'Tersimpan di browser ini',
    savedSafari: 'Tersimpan di browser ini. Safari menghapusnya kalau 7 hari nggak dibuka.',
    updated: 'Perubahan tersimpan',
    failQuota: 'Penyimpanan browser penuh, editan nggak bisa disimpan',
    failBlocked: 'Browser ini menolak penyimpanan. Kalau lagi mode privat, coba di tab biasa.',
    failOther: 'Editan nggak bisa disimpan. Coba lagi ya.',
    openFail: 'Editan itu nggak bisa dibuka',
    failLocked: 'File bersandi nggak disimpan di browser. Unduh hasilnya biar editanmu nggak hilang.', // TODO(copy): draft 2026-12-12
    askTitle: 'Lanjutkan editan terakhir?',
    askBody: 'Editanmu tersimpan otomatis di browser ini, nggak diupload.',
    askWhen: '{name}, diedit {when}',
    askOpen: 'Buka lagi',
    askLater: 'Nanti aja',
    askAll: 'Lihat semua',
    listTitle: 'Editan tersimpan',
    listClose: 'Tutup',
    listEmpty: 'Belum ada editan tersimpan.',
    listManual: 'Yang kamu simpan',
    listAuto: 'Terakhir dibuka',
    listPages: '{count} halaman',
    listOpen: 'Buka',
    listOpenCopy: 'Buka salinan',
    listDelete: 'Hapus',
    listDeleteSure: 'Yakin hapus?',
    listElsewhere: 'Terbuka di tab lain',
    listHere: 'Sedang dibuka',
    listStorage: 'Browser memakai {size} untuk PDFLokal di perangkat ini.',
    listStorageNote: 'Nggak ada yang diupload. Browser bisa menghapusnya sendiri kapan saja.',
    listSafari: 'Safari menghapus data situs yang 7 hari nggak dibuka.',
  },
};
