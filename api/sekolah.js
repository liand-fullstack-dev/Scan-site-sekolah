'use strict';

const { BASE, isValidJenjang, fetchHtml, parseSekolahRows } = require('./_lib');

/**
 * GET /api/sekolah?jenjang=dikdas&kode=050101
 *
 * Mengambil daftar satuan pendidikan dalam satu kecamatan langsung dari
 * halaman listing (sudah memuat NPSN, nama, alamat, kelurahan, dan status
 * negeri/swasta tanpa perlu membuka tiap halaman detail).
 */
module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  }

  const jenjang = String(req.query.jenjang || 'dikdas');
  const kode = req.query.kode ? String(req.query.kode) : '';

  if (!isValidJenjang(jenjang)) {
    return res.status(400).json({ ok: false, error: `Jenjang "${jenjang}" tidak dikenal.` });
  }
  if (!/^\d{6}$/.test(kode)) {
    return res.status(400).json({ ok: false, error: 'Parameter kode kecamatan tidak valid.' });
  }

  const url = `${BASE}/pendidikan/${jenjang}/${kode}/3`;

  try {
    const $ = await fetchHtml(url);
    const data = parseSekolahRows($);
    return res.status(200).json({ ok: true, data, jumlah: data.length });
  } catch (err) {
    return res.status(502).json({ ok: false, error: `Gagal mengambil daftar sekolah: ${err.message}` });
  }
};
