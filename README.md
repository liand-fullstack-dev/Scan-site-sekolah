# Prospektor Sekolah

Alat untuk menemukan satuan pendidikan yang **belum memiliki website**, memakai data resmi
[referensi.data.kemendikdasmen.go.id](https://referensi.data.kemendikdasmen.go.id) (Kemendikdasmen).

Versi ini adalah penulisan ulang total dari script Python awal: sekarang berupa web app
(HTML + Tailwind + JavaScript) dengan serverless functions di Vercel sebagai proxy/parser,
sehingga bisa dipakai langsung dari browser tanpa instalasi apa pun.

## Yang berubah dari script lama

- **Cakupan data lebih luas** — bukan cuma Dikdas/Dikmen, sekarang bisa memilih PAUD, Dikdas,
  Dikmen, Dikmas, dan Dikti (bisa dipilih lebih dari satu jenjang sekaligus).
- **Wilayah dipilih lewat dropdown bertingkat** (provinsi → kab/kota → kecamatan) yang diambil
  langsung dari situs sumber, jadi tidak ada lagi salah-cocok akibat pencarian teks bebas.
- **Field jauh lebih lengkap** — alamat, kelurahan, dan status negeri/swasta langsung dari
  halaman listing (tanpa biaya tambahan), lalu bentuk pendidikan, akreditasi, operator, naungan,
  nomor SK, koordinat lokasi, dan lainnya dari halaman detail tiap NPSN.
- **Dua tahap yang bisa dipisah**: "Cari Sekolah" (cepat, langsung tampil di tabel) dan
  "Ambil Kontak & Website" (bisa dibatasi hanya untuk baris yang sedang tampil/difilter), supaya
  pemindaian wilayah besar tetap terkendali dan sopan terhadap server sumber.
- **Tabel langsung terisi** saat data datang (bukan menunggu proses selesai), lengkap dengan
  filter, pencarian, ekspor CSV, dan dialog detail per sekolah.

## Struktur folder

```
├── api/
│   ├── _lib.js       # helper bersama: fetch+retry, parser HTML (tidak dipetakan jadi endpoint)
│   ├── wilayah.js     # GET daftar provinsi / kab-kota / kecamatan
│   ├── sekolah.js     # GET daftar sekolah dalam satu kecamatan
│   └── detail.js      # GET kontak & profil sekolah per NPSN (batch kecil)
├── index.html          # UI (Tailwind lewat CDN, tanpa emoji — hanya ikon SVG custom)
├── app.js               # semua logika client-side
├── icons.js              # ikon SVG buatan sendiri (tanpa dependensi eksternal)
├── styles.css             # pelengkap kecil di luar utility Tailwind
├── package.json
└── vercel.json            # batas durasi function
```

## Menjalankan / deploy

Butuh [Vercel CLI](https://vercel.com/docs/cli) (`npm i -g vercel`) dan Node.js 18+.

```bash
npm install        # memasang cheerio untuk endpoint /api
vercel dev          # menjalankan versi lokal (default di http://localhost:3000)
```

Deploy ke production:

```bash
vercel --prod
```

Atau import repo-nya langsung lewat dashboard Vercel — tidak perlu konfigurasi tambahan,
`vercel.json` yang disertakan sudah cukup.

## Sumber data kontak: resmi + pelengkap opsional

`api/detail.js` mengambil kontak dengan dua lapis:

1. **Sumber utama (wajib):** halaman detail resmi tiap NPSN di `referensi.data.kemendikdasmen.go.id`.
   Semua field non-kontak (bentuk, akreditasi, koordinat, kecamatan, SK, dst.) HANYA dari sini.
2. **Pelengkap opsional:** kalau telepon/email/website masih kosong dari sumber resmi, dicoba sekali
   lagi lewat [`sekolah.devapi.id`](https://github.com/ikhsan-rfl/api-sekolah) — API komunitas yang
   mensinkron dari Dapodik, **bukan kanal resmi pemerintah**. Field yang terisi lewat jalur ini ditandai
   `pelengkap: [...]` di response API, dan muncul sebagai titik kecil (•) di tabel/dialog detail supaya
   sumbernya tetap jelas ke pengguna.

Beberapa keputusan desain yang sengaja dibuat konservatif di lapis pelengkap ini:

- Dipanggil **satu-per-satu dengan jeda ±1.2 detik** (bukan paralel) — mengikuti batas ~50
  permintaan/menit yang sama seperti dipakai script sumbernya, supaya tidak membebani API gratis
  milik pihak ketiga.
- Ada **anggaran waktu keras** (±8.5 detik) di tiap invocation — begitu mendekati batas durasi function
  atau kena HTTP 429 dari devapi.id, sisa pelengkap langsung dilewati. Data resmi yang sudah didapat
  tetap selalu dikirim; lapis ini tidak pernah bisa menyebabkan data resmi ikut hilang.
- Karena bersifat best-effort dan tidak ada koordinasi rate-limit lintas invocation serverless, pada
  scan besar & paralel beberapa NPSN bisa jadi tidak sempat dapat pelengkap di satu putaran — bukan
  bug, memang dirancang begitu supaya tetap sopan ke API pihak ketiga.

## Catatan tentang NPSN Dikmas

NPSN satuan pendidikan Dikmas (Kursus, TBM, PKBM, SKB, Pondok Pesantren) memakai prefix huruf
(mis. `P9948130`, `K5668061`), bukan angka murni seperti jenjang lain. Parser & validasi di seluruh
endpoint sudah menerima format alfanumerik ini.

## Catatan teknis & batasan

- **Tailwind dipakai lewat CDN** (`cdn.tailwindcss.com`), bukan lewat proses build. Ini pilihan
  sadar demi kesederhanaan deploy (tanpa langkah build yang bisa gagal diam-diam); kalau nanti
  ingin dioptimalkan jadi CSS ter-compile/purge, tinggal pindah ke Tailwind CLI/PostCSS.
- **Batas durasi function** diset 10 detik (`vercel.json`) supaya aman di paket Hobby. Paket Pro
  mengizinkan hingga 60 detik (atau lebih dengan Fluid Compute) — naikkan `maxDuration` di sana
  kalau perlu memproses batch lebih besar sekaligus.
- **Endpoint `/api/detail` dibatasi 10 NPSN per panggilan** dan diproses paralel di server; sisi
  client sendiri mengelompokkan dalam batch kecil (6 NPSN, 3 batch berjalan bersamaan) supaya tidak
  membanjiri situs sumber.
- **Akurasi data bergantung sepenuhnya pada data resmi Kemendikdasmen.** Field seperti telepon,
  email, atau website akan kosong kalau sekolah memang belum/tidak mengisinya di sistem resmi —
  bukan berarti scraper-nya gagal membaca.
- Gunakan secukupnya dan wajar terhadap situs sumber (`referensi.data.kemendikdasmen.go.id`);
  jangan jalankan banyak instance/pemindaian paralel yang berlebihan.
