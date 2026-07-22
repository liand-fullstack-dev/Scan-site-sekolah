'use strict';

const { BASE, isValidJenjang, fetchHtml, parseWilayahLinks } = require('./_lib');

/**
 * GET /api/wilayah?jenjang=dikdas&level=1
 * GET /api/wilayah?jenjang=dikdas&level=2&kode=050000
 * GET /api/wilayah?jenjang=dikdas&level=3&kode=050100
 *
 * level = level target anak yang diminta (1=provinsi, 2=kab/kota, 3=kecamatan)
 * kode  = kode wilayah induk (wajib untuk level 2 dan 3)
 */
module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  }

  const jenjang = String(req.query.jenjang || 'dikdas');
  const level = parseInt(req.query.level, 10);
  const kode = req.query.kode ? String(req.query.kode) : '';

  if (!isValidJenjang(jenjang)) {
    return res.status(400).json({ ok: false, error: `Jenjang "${jenjang}" tidak dikenal.` });
  }
  if (![1, 2, 3].includes(level)) {
    return res.status(400).json({ ok: false, error: 'Parameter level harus 1, 2, atau 3.' });
  }
  if (level > 1 && !/^\d{6}$/.test(kode)) {
    return res.status(400).json({ ok: false, error: 'Parameter kode wilayah induk tidak valid.' });
  }

  const url = level === 1 ? `${BASE}/pendidikan/${jenjang}` : `${BASE}/pendidikan/${jenjang}/${kode}/${level - 1}`;

  try {
    const $ = await fetchHtml(url);
    const data = parseWilayahLinks($, jenjang, level);
    res.setHeader('Cache-Control', 's-maxage=21600, stale-while-revalidate=86400');
    return res.status(200).json({ ok: true, data });
  } catch (err) {
    return res.status(502).json({ ok: false, error: `Gagal mengambil data wilayah: ${err.message}` });
  }
};
