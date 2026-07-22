'use strict';

const { BASE, fetchHtml, extractDetailFields, fetchDevapiKontak } = require('./_lib');

// Dibatasi kecil per panggilan agar aman terhadap batas durasi function di Vercel
// (fetch tiap NPSN dijalankan paralel, jadi total waktu ≈ NPSN yang paling lambat).
const MAX_BATCH = 10;

// Batas waktu aman untuk seluruh invocation (vercel.json set maxDuration 10 detik) —
// tahap pelengkap devapi.id akan berhenti sebelum ini terlampaui, supaya data resmi
// yang sudah didapat tetap terkirim, bukannya ikut hilang karena function dimatikan paksa.
const HARD_BUDGET_MS = 8500;

// ~50 permintaan/menit ke devapi.id, sama seperti batas yang dipakai script sumbernya —
// supaya tidak membebani API gratis milik pihak ketiga di luar kewajaran.
const DEVAPI_MIN_GAP_MS = 1200;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * GET /api/detail?npsn=20500518,P9948130,...
 *
 * Sumber utama & satu-satunya yang WAJIB: halaman detail resmi tiap NPSN di
 * referensi.data.kemendikdasmen.go.id (bentuk, akreditasi, koordinat, dst — lengkap).
 *
 * Sumber pelengkap OPSIONAL: sekolah.devapi.id (API komunitas, bukan resmi), dipanggil
 * satu-per-satu dengan jeda, HANYA untuk NPSN yang telepon/email/website-nya masih
 * kosong dari data resmi. Field yang terisi lewat jalur ini ditandai di `pelengkap`
 * supaya sisi tampilan bisa memberi tahu penggunanya data itu dari mana.
 */
module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  }

  const raw = String(req.query.npsn || '');
  const list = raw
    .split(',')
    .map((s) => s.trim())
    // NPSN umumnya 8 digit angka, tapi Dikmas (Kursus/PKBM/SKB/dll.) memakai prefix huruf.
    .filter((s) => /^[A-Za-z0-9]{6,10}$/.test(s));

  if (list.length === 0) {
    return res.status(400).json({ ok: false, error: 'Parameter npsn kosong atau tidak valid.' });
  }

  const batch = list.slice(0, MAX_BATCH);
  const startedAt = Date.now();

  // Tahap 1: data resmi, paralel.
  const entries = await Promise.all(
    batch.map(async (npsn) => {
      try {
        const $ = await fetchHtml(`${BASE}/pendidikan/npsn/${npsn}`, { retries: 1, timeoutMs: 8000 });
        return [npsn, { ok: true, ...extractDetailFields($), pelengkap: [] }];
      } catch (err) {
        return [npsn, { ok: false, error: err.message }];
      }
    })
  );
  const data = Object.fromEntries(entries);

  // Tahap 2: pelengkap devapi.id, sekuensial + berjeda, dan berhenti lebih awal kalau
  // waktu hampir habis atau sudah kena rate limit (429) supaya tidak menekan API-nya.
  let lastDevapiCallAt = 0;
  let devapiRateLimited = false;

  for (const npsn of batch) {
    if (devapiRateLimited || Date.now() - startedAt > HARD_BUDGET_MS) break;

    const item = data[npsn];
    if (!item || !item.ok) continue;

    const butuh = { telepon: !item.telepon, email: !item.email, website: !item.website };
    if (!butuh.telepon && !butuh.email && !butuh.website) continue;

    const gapTerlewati = Date.now() - lastDevapiCallAt;
    if (gapTerlewati < DEVAPI_MIN_GAP_MS) await sleep(DEVAPI_MIN_GAP_MS - gapTerlewati);
    if (Date.now() - startedAt > HARD_BUDGET_MS) break;

    lastDevapiCallAt = Date.now();
    const tambahan = await fetchDevapiKontak(npsn);

    if (tambahan && tambahan.rateLimited) {
      devapiRateLimited = true;
      continue;
    }
    if (tambahan) {
      const dipakai = [];
      if (butuh.telepon && tambahan.telepon) { item.telepon = tambahan.telepon; dipakai.push('telepon'); }
      if (butuh.email && tambahan.email) { item.email = tambahan.email; dipakai.push('email'); }
      if (butuh.website && tambahan.website) { item.website = tambahan.website; dipakai.push('website'); }
      if (dipakai.length) item.pelengkap = dipakai;
    }
  }

  const diabaikan = list.length - batch.length;
  return res.status(200).json({ ok: true, data, diabaikan });
};
