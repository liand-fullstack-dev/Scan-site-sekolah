'use strict';

/**
 * Modul bersama untuk mengambil & mem-parsing data dari
 * referensi.data.kemendikdasmen.go.id (sumber data publik Kemendikdasmen).
 *
 * Semua endpoint di /api memakai modul ini. Nama file diawali underscore
 * agar Vercel tidak memperlakukannya sebagai route tersendiri.
 */

const cheerio = require('cheerio');

const BASE = 'https://referensi.data.kemendikdasmen.go.id';
// API komunitas (bukan resmi pemerintah) yang mensinkron data dari Dapodik — dipakai HANYA
// sebagai pelengkap opsional saat kontak dari situs resmi kosong. Lihat fetchDevapiKontak().
const DEVAPI_URL = 'https://sekolah.devapi.id/sekolah';

// Jenjang yang tersedia di situs sumber. Semua memakai skema URL yang sama:
// {BASE}/pendidikan/{jenjang}/{kode6digit}/{level}
const JENJANG = {
  paud: { label: 'PAUD', deskripsi: 'Pendidikan Anak Usia Dini (TK/KB/TPA/RA)' },
  dikdas: { label: 'Dikdas', deskripsi: 'Pendidikan Dasar (SD/MI/SMP/MTs)' },
  dikmen: { label: 'Dikmen', deskripsi: 'Pendidikan Menengah (SMA/SMK/MA)' },
  dikmas: { label: 'Dikmas', deskripsi: 'Pendidikan Masyarakat (PKBM/Kesetaraan)' },
  dikti: { label: 'Dikti', deskripsi: 'Pendidikan Tinggi' },
};

const UA = 'Mozilla/5.0 (compatible; ProspektorSekolah/2.0; +https://vercel.com) AppleWebKit/537.36';

function isValidJenjang(j) {
  return Object.prototype.hasOwnProperty.call(JENJANG, j);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Ambil HTML dari upstream dengan timeout & retry, lalu kembalikan
 * instance cheerio yang siap di-query.
 */
async function fetchHtml(url, { retries = 2, timeoutMs = 4500 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt < retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': UA,
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!response.ok) {
        throw new Error(`Situs sumber membalas HTTP ${response.status}`);
      }
      const html = await response.text();
      return cheerio.load(html);
    } catch (err) {
      clearTimeout(timer);
      lastErr = err.name === 'AbortError' ? new Error('Waktu tunggu situs sumber habis') : err;
      if (attempt < retries - 1) await sleep(300 * (attempt + 1));
    }
  }
  throw lastErr;
}

function cleanText(s) {
  return (s || '').replace(/\s+/g, ' ').trim();
}

/**
 * Parsing halaman wilayah (provinsi / kab-kota / kecamatan).
 * targetLevel = level yang tertulis di akhir URL anak (1, 2, atau 3).
 */
function parseWilayahLinks($, jenjang, targetLevel) {
  const seen = new Map();
  const re = new RegExp(`^/pendidikan/${jenjang}/(\\d{6})/${targetLevel}(?:/|$)`);
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href') || '';
    let pathname = href;
    try {
      pathname = new URL(href, BASE).pathname;
    } catch (_) {
      /* href relatif tak baku, abaikan hasil parse URL & pakai apa adanya */
    }
    const m = re.exec(pathname);
    if (!m) return;
    const kode = m[1];
    const nama = cleanText($(el).text());
    if (nama && !seen.has(kode)) seen.set(kode, nama);
  });
  return Array.from(seen, ([kode, nama]) => ({ kode, nama })).sort((a, b) =>
    a.nama.localeCompare(b.nama, 'id')
  );
}

/**
 * Parsing halaman "Daftar Satuan Pendidikan per Kecamatan" (level 3).
 * Kolom tabel sumber: No | NPSN | Nama Satuan Pendidikan | Alamat | Kelurahan | Status
 */
function parseSekolahRows($) {
  const rows = [];
  $('table tr').each((_, tr) => {
    const tds = $(tr).find('td');
    if (tds.length < 3) return;

    let npsn = null;
    let npsnIdx = -1;
    tds.each((i, td) => {
      if (npsn) return;
      const a = $(td).find('a[href*="/pendidikan/npsn/"]').first();
      if (!a.length) return;
      // NPSN biasanya 8 digit angka, tapi untuk Dikmas (Kursus/PKBM/SKB/dll.) memakai
      // prefix huruf, mis. "P9948130" atau "K5668061" — jadi dicocokkan alfanumerik.
      const m = /\/pendidikan\/npsn\/([A-Za-z0-9]+)/.exec(a.attr('href') || '');
      if (m) {
        npsn = m[1];
        npsnIdx = i;
      }
    });
    if (!npsn) return;

    const cells = tds.map((_, td) => cleanText($(td).text())).get();
    rows.push({
      npsn,
      nama: cells[npsnIdx + 1] || '',
      alamat: cells[npsnIdx + 2] || '',
      kelurahan: cells[npsnIdx + 3] || '',
      status: (cells[npsnIdx + 4] || '').toUpperCase(),
    });
  });

  // Dedup jaga-jaga bila NPSN yang sama kebawa di lebih dari satu baris/tabel.
  const dedup = new Map();
  for (const row of rows) {
    if (row.nama && !dedup.has(row.npsn)) dedup.set(row.npsn, row);
  }
  return Array.from(dedup.values());
}

// Label field pada halaman detail NPSN (semua dicocokkan huruf kecil).
// Mencakup 4 blok: Identitas, Dokumen & Perijinan, Sarana & Prasarana, Kontak, Peta.
const DETAIL_LABELS = {
  alamat: 'alamat',
  'desa/kelurahan': 'kelurahan',
  'kecamatan/kota (ln)': 'kecamatan',
  'kab.-kota/negara (ln)': 'kabKota',
  'kab-kota/negara (ln)': 'kabKota',
  'propinsi/luar negeri (ln)': 'provinsi',
  'status sekolah': 'status',
  'bentuk pendidikan': 'bentuk',
  'jenjang pendidikan': 'jenjangPendidikan',
  'kementerian pembina': 'kementerianPembina',
  naungan: 'naungan',
  npyp: 'npyp',
  'no. sk. pendirian': 'noSkPendirian',
  'tanggal sk. pendirian': 'tglSkPendirian',
  'nomor sk operasional': 'noSkOperasional',
  'tanggal sk operasional': 'tglSkOperasional',
  akreditasi: 'akreditasi',
  'luas tanah': 'luasTanah',
  'akses internet': 'aksesInternet',
  'sumber listrik': 'sumberListrik',
  fax: 'fax',
  telepon: 'telepon',
  email: 'email',
  website: 'website',
  operator: 'operator',
  lintang: 'lintang',
  bujur: 'bujur',
};

const LABEL_LINE_RE = /^([A-Za-zÀ-ÿ.\-/() ]{2,40}?)\s*:\s*(.*)$/;

function applyLabelValue(out, rawLabel, rawValue) {
  const key = cleanText(rawLabel).toLowerCase();
  const field = DETAIL_LABELS[key];
  if (!field || out[field]) return;
  let value = cleanText(rawValue);
  if (!value || value === '-' || value.toLowerCase() === key) value = '';
  out[field] = value;
}

/**
 * Ekstraksi field halaman detail sekolah (/pendidikan/npsn/{npsn}).
 * Dipakai strategi ganda karena bagian "Identitas" dirender sebagai
 * daftar (li/p), sedangkan "Dokumen", "Sarana", dan "Kontak" dirender
 * sebagai tabel (tr/td) — keduanya perlu ditangani agar data lengkap.
 */
function extractDetailFields($) {
  const out = {};

  // Strategi A: baris tabel — sel terakhir dianggap nilai, sel lain dicek sbg label.
  $('table tr').each((_, tr) => {
    const cells = $(tr)
      .find('td')
      .map((_, td) => cleanText($(td).text()))
      .get();
    if (cells.length < 2) return;
    const value = cells[cells.length - 1];
    for (const label of cells.slice(0, -1)) {
      if (DETAIL_LABELS[label.toLowerCase()]) {
        applyLabelValue(out, label, value);
        break;
      }
    }
  });

  // Strategi B: elemen "daun" (li/dt/dd/p/span) berformat "Label : Nilai".
  // Diproses satu-per-satu (bukan induknya) supaya teks antar baris tidak menyatu.
  $('li, dt, dd, p, span').each((_, el) => {
    const line = cleanText($(el).text());
    const m = LABEL_LINE_RE.exec(line);
    if (m) applyLabelValue(out, m[1], m[2]);
  });

  return out;
}

/**
 * Ambil telepon/email/website sebuah NPSN dari sekolah.devapi.id — API komunitas
 * (github.com/ikhsan-rfl/api-sekolah) yang mensinkron dari Dapodik, BUKAN kanal resmi
 * pemerintah. Dipakai murni sebagai pelengkap opsional di api/detail.js: kalau situs
 * resmi sudah mengisi field-nya, fungsi ini tidak pernah dipanggil untuk field itu.
 *
 * Mengembalikan `{ rateLimited: true }` saat kena HTTP 429 (supaya pemanggil berhenti
 * mencoba lagi di batch yang sama), atau `null` kalau gagal/tidak ada match — keduanya
 * dianggap "pelengkap tidak tersedia", bukan error yang menggagalkan data resmi.
 */
async function fetchDevapiKontak(npsn) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(`${DEVAPI_URL}?npsn=${encodeURIComponent(npsn)}`, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (response.status === 429) return { rateLimited: true };
    if (!response.ok) return null;
    const json = await response.json();
    const hasil = Array.isArray(json.data) ? json.data : [];
    const cocok = hasil.find((d) => String(d.npsn || '') === String(npsn)) || hasil[0] || null;
    if (!cocok) return null;
    const kontak = cocok.kontak || {};
    return {
      telepon: cleanText(kontak.nomor_telepon || kontak.nomor_fax || ''),
      email: cleanText(kontak.email || ''),
      website: cleanText(kontak.website || ''),
    };
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  BASE,
  JENJANG,
  isValidJenjang,
  fetchHtml,
  cleanText,
  parseWilayahLinks,
  parseSekolahRows,
  extractDetailFields,
  fetchDevapiKontak,
};
