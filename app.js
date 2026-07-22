'use strict';

/* ---------- Konstanta ---------- */

const JENJANG_META = {
  dikdas: { label: 'Dikdas', hint: 'SD/MI/SMP/MTs' },
  dikmen: { label: 'Dikmen', hint: 'SMA/SMK/MA' },
  paud: { label: 'PAUD', hint: 'TK/KB/RA' },
  dikmas: { label: 'Dikmas', hint: 'PKBM/Kesetaraan' },
  dikti: { label: 'Dikti', hint: 'Perguruan tinggi' },
};
const JENJANG_ORDER = ['dikdas', 'dikmen', 'paud', 'dikmas', 'dikti'];
// Dipakai khusus untuk menelusuri geografi wilayah (Dikdas = cakupan kecamatan paling lengkap se-Indonesia).
// Kode wilayah bersifat baku lintas jenjang, jadi tetap valid dipakai untuk jenjang lain saat pencarian sekolah.
const BROWSE_JENJANG = 'dikdas';
const KONTAK_BATCH_SIZE = 6;
const KONTAK_CONCURRENCY = 3;

/* ---------- State ---------- */

const state = {
  jenjangSelected: new Set(['dikdas', 'dikmen']),
  provinsi: [],
  kabkota: [],
  kecamatan: [],
  kecamatanMap: new Map(),
  rows: new Map(),
  order: [],
  bentukSeen: new Set(),
  scanRunning: false,
  kontakRunning: false,
  runToken: 0,
  kontakToken: 0,
};

const els = {};

/* ---------- Util ---------- */

function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function safeUrl(raw) {
  if (!raw) return '';
  let s = String(raw).trim();
  if (!s || s === '-') return '';
  if (/^javascript:/i.test(s)) return '';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.toString();
  } catch (_) {
    return '';
  }
}

function debounce(fn, wait) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}

function slugify(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'data';
}

function qs(params) {
  return Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
}

async function apiGet(path, params = {}) {
  const query = qs(params);
  const res = await fetch(`/api/${path}${query ? '?' + query : ''}`);
  let body;
  try {
    body = await res.json();
  } catch (_) {
    throw new Error('Respons tidak valid dari server.');
  }
  if (!res.ok || !body.ok) throw new Error(body.error || `Permintaan gagal (${res.status})`);
  return body;
}

// Pool sederhana agar beberapa permintaan berjalan bersamaan tanpa membanjiri
// situs sumber sekaligus (sopan terhadap server & tetap cepat).
async function asyncPool(limit, items, iterator) {
  const executing = new Set();
  const results = [];
  for (const item of items) {
    const p = Promise.resolve().then(() => iterator(item));
    results.push(p);
    executing.add(p);
    const settle = () => executing.delete(p);
    p.then(settle, settle);
    if (executing.size >= limit) await Promise.race(executing);
  }
  return Promise.all(results);
}

function mountIcons(root) {
  (root || document).querySelectorAll('[data-icon]').forEach((el) => {
    if (el.dataset.mounted) return;
    el.innerHTML = window.Icons.icon(el.dataset.icon, 'w-full h-full');
    el.dataset.mounted = '1';
  });
}

function setTopProgress(fraction) {
  const bar = els.topProgress.querySelector('span');
  if (fraction === null) {
    els.topProgress.style.opacity = '0';
    bar.style.transform = 'scaleX(0)';
    return;
  }
  els.topProgress.style.opacity = '1';
  bar.style.transform = `scaleX(${Math.max(0.04, Math.min(1, fraction))})`;
}

/* ---------- Jenjang chips ---------- */

function renderJenjangChips() {
  els.jenjangBox.innerHTML = JENJANG_ORDER.map((id) => {
    const meta = JENJANG_META[id];
    const active = state.jenjangSelected.has(id);
    return `<button type="button" data-jenjang="${id}" aria-pressed="${active}"
      class="inline-flex flex-col items-start px-3.5 py-2 rounded-xl border text-left transition-colors ${
        active ? 'bg-ink text-white border-ink' : 'bg-white text-ink border-black/10 hover:border-black/25'
      }">
      <span class="text-[13px] font-medium leading-tight">${meta.label}</span>
      <span class="text-[10.5px] leading-tight ${active ? 'text-white/70' : 'text-ink-tertiary'}">${meta.hint}</span>
    </button>`;
  }).join('');
}

/* ---------- Wilayah cascading ---------- */

async function loadProvinsi() {
  els.provinsiSelect.disabled = true;
  els.provinsiSelect.innerHTML = '<option value="">Memuat…</option>';
  try {
    const resp = await apiGet('wilayah', { jenjang: BROWSE_JENJANG, level: 1 });
    state.provinsi = resp.data;
    els.provinsiSelect.innerHTML =
      '<option value="">Pilih provinsi…</option>' + resp.data.map((p) => `<option value="${p.kode}">${esc(p.nama)}</option>`).join('');
    els.provinsiSelect.disabled = false;
  } catch (err) {
    els.provinsiSelect.innerHTML = '<option value="">Gagal memuat provinsi</option>';
    console.error(err);
  }
}

async function loadKabKota(kodeProvinsi) {
  els.kabSelect.disabled = true;
  els.kabSelect.innerHTML = '<option value="">Memuat…</option>';
  resetKecSelect('Pilih kab/kota dulu');
  updateMulaiEnabled();
  try {
    const resp = await apiGet('wilayah', { jenjang: BROWSE_JENJANG, level: 2, kode: kodeProvinsi });
    state.kabkota = resp.data;
    els.kabSelect.innerHTML =
      '<option value="">Pilih kabupaten/kota…</option>' + resp.data.map((k) => `<option value="${k.kode}">${esc(k.nama)}</option>`).join('');
    els.kabSelect.disabled = false;
  } catch (err) {
    els.kabSelect.innerHTML = '<option value="">Gagal memuat</option>';
    console.error(err);
  }
  updateMulaiEnabled();
}

async function loadKecamatan(kodeKab) {
  els.kecSelect.disabled = true;
  els.kecSelect.innerHTML = '<option value="">Memuat…</option>';
  updateMulaiEnabled();
  try {
    const resp = await apiGet('wilayah', { jenjang: BROWSE_JENJANG, level: 3, kode: kodeKab });
    state.kecamatan = resp.data;
    state.kecamatanMap = new Map(resp.data.map((k) => [k.kode, k]));
    els.kecSelect.innerHTML =
      '<option value="">Pilih kecamatan…</option>' +
      `<option value="__ALL__">— Semua kecamatan (${resp.data.length}) —</option>` +
      resp.data.map((k) => `<option value="${k.kode}">${esc(k.nama)}</option>`).join('');
    els.kecSelect.disabled = false;
  } catch (err) {
    els.kecSelect.innerHTML = '<option value="">Gagal memuat</option>';
    console.error(err);
  }
  updateMulaiEnabled();
}

function resetKecSelect(placeholder) {
  els.kecSelect.disabled = true;
  els.kecSelect.innerHTML = `<option value="">${esc(placeholder)}</option>`;
  state.kecamatan = [];
  state.kecamatanMap = new Map();
}

function updateMulaiEnabled() {
  const ready =
    !!els.provinsiSelect.value && !!els.kabSelect.value && !!els.kecSelect.value && state.jenjangSelected.size > 0 && !state.scanRunning;
  els.mulaiBtn.disabled = !ready;

  if (els.kecSelect.value === '__ALL__' && state.kecamatan.length > 0) {
    const totalWilayah = state.kecamatan.length * state.jenjangSelected.size;
    els.scanWarning.classList.remove('hidden');
    els.scanWarningText.textContent = `Memindai seluruh ${state.kecamatan.length} kecamatan × ${state.jenjangSelected.size} jenjang (±${totalWilayah} permintaan daftar sekolah). Bisa memakan waktu beberapa menit — Anda bisa menghentikannya kapan saja.`;
  } else {
    els.scanWarning.classList.add('hidden');
  }
}

/* ---------- Tabel: render baris ---------- */

function kontakCellPlaceholder(row) {
  if (row.kontakStatus === 'memuat') {
    return '<span class="inline-flex items-center gap-1 text-ink-tertiary"><span data-icon="loader" class="w-3 h-3 block spin"></span>Memuat</span>';
  }
  if (row.kontakStatus === 'gagal') return '<span class="text-danger text-[12.5px]">Gagal</span>';
  return '<span class="text-ink-tertiary">—</span>';
}

function statusBadgeHtml(status) {
  if (status === 'NEGERI') {
    return '<span class="inline-flex items-center gap-1.5 text-[12px]"><span class="w-1.5 h-1.5 rounded-full bg-accent inline-block shrink-0"></span>Negeri</span>';
  }
  if (status === 'SWASTA') {
    return '<span class="inline-flex items-center gap-1.5 text-[12px]"><span class="w-1.5 h-1.5 rounded-full bg-ink-tertiary inline-block shrink-0"></span>Swasta</span>';
  }
  return '<span class="text-ink-tertiary">—</span>';
}

function trHtml(row) {
  return `<tr data-npsn="${row.npsn}" class="row-enter hover:bg-black/[0.015]">
    <td class="sticky-col bg-white px-4 py-2.5 align-top">
      <p class="font-medium text-[13.5px] leading-snug">${esc(row.nama)}</p>
      <p class="text-[11px] text-ink-tertiary tabular mt-0.5">NPSN ${esc(row.npsn)}</p>
    </td>
    <td class="px-3 py-2.5 align-top" data-cell="bentuk"><span class="text-ink-tertiary">—</span></td>
    <td class="px-3 py-2.5 align-top" data-cell="status">${statusBadgeHtml(row.status)}</td>
    <td class="px-3 py-2.5 align-top max-w-[220px]"><span class="text-ink-secondary">${esc(row.alamat) || '—'}</span></td>
    <td class="px-3 py-2.5 align-top"><span class="text-ink-secondary">${esc(row.kecamatanNama) || '—'}</span></td>
    <td class="px-3 py-2.5 align-top tabular" data-cell="telepon">${kontakCellPlaceholder(row)}</td>
    <td class="px-3 py-2.5 align-top" data-cell="email">${kontakCellPlaceholder(row)}</td>
    <td class="px-3 py-2.5 align-top" data-cell="website">${kontakCellPlaceholder(row)}</td>
    <td class="px-3 py-2.5 align-top" data-cell="akreditasi">${kontakCellPlaceholder(row)}</td>
    <td class="px-2 py-2.5 align-top">
      <button type="button" class="detail-btn text-ink-tertiary hover:text-ink" data-npsn="${row.npsn}" title="Lihat detail lengkap" aria-label="Lihat detail lengkap">
        <span data-icon="info" class="w-4 h-4 block"></span>
      </button>
    </td>
  </tr>`;
}

// Titik kecil ini menandai field yang diisi dari sekolah.devapi.id (pelengkap opsional,
// bukan data resmi) — supaya siapa pun yang lihat tabel tahu asal datanya kalau perlu.
function pelengkapMark(row, field) {
  if (!row.pelengkap || !row.pelengkap.includes(field)) return '';
  return `<sup class="text-[9px] text-ink-tertiary ml-0.5 cursor-help" title="Dilengkapi dari sekolah.devapi.id (API komunitas, bukan data resmi Kemendikdasmen)">•</sup>`;
}

function renderKontakCell(row, field) {
  if (row.kontakStatus === 'memuat') return kontakCellPlaceholder(row);
  if (row.kontakStatus === 'gagal') return kontakCellPlaceholder(row);

  if (field === 'website') {
    const url = safeUrl(row.website);
    if (url) {
      const label = row.website.replace(/^https?:\/\//i, '').replace(/\/$/, '');
      return `<a href="${esc(url)}" target="_blank" rel="noopener" class="inline-flex items-center gap-1 text-accent hover:underline max-w-[150px]">
        <span data-icon="externalLink" class="w-3 h-3 block shrink-0"></span><span class="truncate">${esc(label)}</span></a>${pelengkapMark(row, 'website')}`;
    }
    return '<span class="inline-flex items-center gap-1 text-[11.5px] text-danger bg-danger-tint px-2 py-0.5 rounded-full"><span data-icon="xCircle" class="w-3 h-3 block"></span>Belum ada</span>';
  }
  if (field === 'akreditasi') {
    return row.akreditasi
      ? `<span class="inline-flex items-center justify-center w-6 h-6 rounded-md bg-black/5 text-[12px] font-semibold">${esc(row.akreditasi)}</span>`
      : '<span class="text-ink-tertiary">—</span>';
  }
  if (field === 'bentuk') {
    return row.bentuk ? `<span class="text-ink-secondary">${esc(row.bentuk)}</span>` : '<span class="text-ink-tertiary">—</span>';
  }
  const value = row[field];
  if (!value) return '<span class="text-ink-tertiary">—</span>';
  return `<span class="text-ink-secondary">${esc(value)}</span>${pelengkapMark(row, field)}`;
}

function appendRowToTable(row) {
  els.tableBody.insertAdjacentHTML('beforeend', trHtml(row));
  const tr = els.tableBody.lastElementChild;
  mountIcons(tr);
  if (!rowMatchesFilters(row)) tr.classList.add('hidden');
  els.tableEmptyState.classList.add('hidden');
}

function updateRowInTable(npsn) {
  const row = state.rows.get(npsn);
  const tr = els.tableBody.querySelector(`tr[data-npsn="${npsn}"]`);
  if (!row || !tr) return;
  ['bentuk', 'telepon', 'email', 'website', 'akreditasi'].forEach((field) => {
    const cell = tr.querySelector(`[data-cell="${field}"]`);
    if (cell) cell.innerHTML = renderKontakCell(row, field);
  });
  mountIcons(tr);
  tr.classList.toggle('hidden', !rowMatchesFilters(row));
}

/* ---------- Filter & statistik ---------- */

function rowMatchesFilters(row) {
  const q = els.searchInput.value.trim().toLowerCase();
  if (q) {
    const hay = `${row.nama} ${row.alamat} ${row.kelurahan}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  if (els.statusFilterSelect.value && row.status !== els.statusFilterSelect.value) return false;
  if (els.bentukFilterSelect.value && row.bentuk !== els.bentukFilterSelect.value) return false;
  if (els.onlyNoWebsiteToggle.checked) {
    if (row.kontakStatus !== 'selesai') return false;
    if (row.website) return false;
  }
  return true;
}

function applyFilters() {
  let visible = 0;
  for (const npsn of state.order) {
    const row = state.rows.get(npsn);
    const tr = els.tableBody.querySelector(`tr[data-npsn="${npsn}"]`);
    if (!row || !tr) continue;
    const match = rowMatchesFilters(row);
    tr.classList.toggle('hidden', !match);
    if (match) visible++;
  }
  els.tableEmptyState.classList.toggle('hidden', visible > 0 || state.order.length === 0);
}

function refreshBentukOptions() {
  const current = els.bentukFilterSelect.value;
  const options = Array.from(state.bentukSeen).sort((a, b) => a.localeCompare(b, 'id'));
  els.bentukFilterSelect.innerHTML =
    '<option value="">Semua bentuk</option>' + options.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join('');
  if (options.includes(current)) els.bentukFilterSelect.value = current;
}

function updateStats() {
  const rows = state.order.map((n) => state.rows.get(n));
  const dicek = rows.filter((r) => r.kontakStatus === 'selesai');
  const tanpaWeb = dicek.filter((r) => !r.website).length;
  const adaWeb = dicek.length - tanpaWeb;
  els.statTotal.textContent = rows.length.toLocaleString('id-ID');
  els.statTanpaWeb.textContent = tanpaWeb.toLocaleString('id-ID');
  els.statAdaWeb.textContent = adaWeb.toLocaleString('id-ID');
  els.statAdaKontak.textContent = dicek.length.toLocaleString('id-ID');
}

/* ---------- Tahap 1: cari daftar sekolah ---------- */

function setScanUiRunning(running) {
  state.scanRunning = running;
  els.mulaiBtn.classList.toggle('hidden', running);
  els.stopBtn.classList.toggle('hidden', !running);
  els.provinsiSelect.disabled = running;
  els.kabSelect.disabled = running || !els.provinsiSelect.value;
  els.kecSelect.disabled = running || !els.kabSelect.value;
  updateMulaiEnabled();
}

async function runPencarian() {
  if (state.scanRunning || state.kontakRunning) return;
  const kodeProvinsi = els.provinsiSelect.value;
  const kodeKab = els.kabSelect.value;
  const kecValue = els.kecSelect.value;
  if (!kodeProvinsi || !kodeKab || !kecValue) return;
  const jenjangList = Array.from(state.jenjangSelected);
  if (jenjangList.length === 0) return;

  const targets = kecValue === '__ALL__' ? state.kecamatan.slice() : [state.kecamatanMap.get(kecValue)];
  if (targets.length === 0 || !targets[0]) return;

  state.rows.clear();
  state.order = [];
  state.bentukSeen = new Set();
  els.tableBody.innerHTML = '';
  els.bentukFilterSelect.innerHTML = '<option value="">Semua bentuk</option>';
  els.idleState.classList.add('hidden');
  els.resultsSection.classList.remove('hidden');
  els.statsSection.classList.remove('hidden');
  els.ambilKontakBtn.disabled = true;
  els.tableEmptyState.classList.add('hidden');
  updateStats();

  const myToken = ++state.runToken;
  setScanUiRunning(true);
  setTopProgress(0);

  const jobs = [];
  for (const kec of targets) for (const jenjang of jenjangList) jobs.push({ kec, jenjang });
  const totalJobs = jobs.length;
  let doneJobs = 0;
  let foundCount = 0;

  await asyncPool(3, jobs, async (job) => {
    if (state.runToken !== myToken) return;
    try {
      const resp = await apiGet('sekolah', { jenjang: job.jenjang, kode: job.kec.kode });
      if (state.runToken !== myToken) return;
      for (const item of resp.data) {
        if (state.rows.has(item.npsn)) continue;
        const row = {
          npsn: item.npsn,
          nama: item.nama,
          alamat: item.alamat,
          kelurahan: item.kelurahan,
          kecamatanNama: job.kec.nama,
          status: item.status,
          bentuk: '',
          kecamatan: '',
          kabKota: '',
          provinsi: '',
          telepon: '',
          email: '',
          website: '',
          akreditasi: '',
          operator: '',
          naungan: '',
          kementerianPembina: '',
          noSkPendirian: '',
          tglSkPendirian: '',
          noSkOperasional: '',
          tglSkOperasional: '',
          luasTanah: '',
          aksesInternet: '',
          sumberListrik: '',
          lintang: '',
          bujur: '',
          pelengkap: [],
          kontakStatus: 'belum',
        };
        state.rows.set(item.npsn, row);
        state.order.push(item.npsn);
        appendRowToTable(row);
        foundCount++;
      }
    } catch (err) {
      console.error(err);
    } finally {
      if (state.runToken === myToken) {
        doneJobs++;
        setTopProgress(doneJobs / totalJobs);
        els.progressText.textContent = `Memuat daftar sekolah — ${doneJobs}/${totalJobs} wilayah diproses • ${foundCount} sekolah ditemukan`;
        updateStats();
      }
    }
  });

  if (state.runToken === myToken) {
    setScanUiRunning(false);
    setTopProgress(null);
    els.progressText.textContent = `Selesai — ${foundCount} sekolah ditemukan dari ${totalJobs} kombinasi wilayah/jenjang.`;
    els.ambilKontakBtn.disabled = state.order.length === 0;
    updateStats();
    applyFilters();
  }
}

/* ---------- Tahap 2: ambil kontak & website ---------- */

function setKontakUiRunning(running) {
  state.kontakRunning = running;
  els.ambilKontakBtn.classList.toggle('hidden', running);
  els.stopKontakBtn.classList.toggle('hidden', !running);
  if (running) els.mulaiBtn.disabled = true;
  else updateMulaiEnabled();
}

async function runAmbilKontak() {
  if (state.scanRunning || state.kontakRunning) return;
  const hanyaTampil = els.hanyaTampilToggle.checked;
  const candidates = state.order
    .map((npsn) => state.rows.get(npsn))
    .filter((row) => row && row.kontakStatus !== 'selesai' && row.kontakStatus !== 'memuat')
    .filter((row) => {
      if (!hanyaTampil) return true;
      const tr = els.tableBody.querySelector(`tr[data-npsn="${row.npsn}"]`);
      return tr && !tr.classList.contains('hidden');
    });

  if (candidates.length === 0) {
    els.kontakProgressText.textContent = 'Tidak ada baris yang perlu diambil kontaknya.';
    return;
  }

  const myToken = ++state.kontakToken;
  setKontakUiRunning(true);
  setTopProgress(0);

  for (const row of candidates) {
    row.kontakStatus = 'memuat';
    updateRowInTable(row.npsn);
  }

  const total = candidates.length;
  let done = 0;

  await asyncPool(KONTAK_CONCURRENCY, chunk(candidates, KONTAK_BATCH_SIZE), async (batch) => {
    if (state.kontakToken !== myToken) return;
    try {
      const resp = await apiGet('detail', { npsn: batch.map((r) => r.npsn).join(',') });
      if (state.kontakToken !== myToken) return;
      for (const row of batch) {
        const d = resp.data[row.npsn];
        if (d && d.ok) {
          Object.assign(row, {
            bentuk: d.bentuk || '',
            kecamatan: d.kecamatan || '',
            kabKota: d.kabKota || '',
            provinsi: d.provinsi || '',
            telepon: d.telepon || '',
            email: d.email || '',
            website: d.website || '',
            akreditasi: d.akreditasi || '',
            operator: d.operator || '',
            naungan: d.naungan || '',
            kementerianPembina: d.kementerianPembina || '',
            noSkPendirian: d.noSkPendirian || '',
            tglSkPendirian: d.tglSkPendirian || '',
            noSkOperasional: d.noSkOperasional || '',
            tglSkOperasional: d.tglSkOperasional || '',
            luasTanah: d.luasTanah || '',
            aksesInternet: d.aksesInternet || '',
            sumberListrik: d.sumberListrik || '',
            lintang: d.lintang || '',
            bujur: d.bujur || '',
            pelengkap: d.pelengkap || [],
            kontakStatus: 'selesai',
          });
          if (row.bentuk) state.bentukSeen.add(row.bentuk);
        } else {
          row.kontakStatus = 'gagal';
        }
        updateRowInTable(row.npsn);
      }
    } catch (err) {
      for (const row of batch) {
        row.kontakStatus = 'gagal';
        updateRowInTable(row.npsn);
      }
    } finally {
      if (state.kontakToken === myToken) {
        done += batch.length;
        setTopProgress(done / total);
        els.kontakProgressText.textContent = `Mengambil kontak — ${Math.min(done, total)}/${total} sekolah`;
        updateStats();
        refreshBentukOptions();
      }
    }
  });

  if (state.kontakToken === myToken) {
    setKontakUiRunning(false);
    setTopProgress(null);
    els.kontakProgressText.textContent = `Selesai — kontak diambil untuk ${total} sekolah.`;
    updateStats();
    applyFilters();
  }
}

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/* ---------- Ekspor CSV ---------- */

function csvField(value) {
  const s = String(value ?? '');
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function exportCsv() {
  const header = [
    'NPSN', 'Nama Sekolah', 'Bentuk', 'Status', 'Alamat', 'Kelurahan', 'Kecamatan', 'Kab/Kota', 'Provinsi',
    'Telepon', 'Email', 'Website', 'Akreditasi',
  ];
  const lines = [header];
  for (const npsn of state.order) {
    const row = state.rows.get(npsn);
    const tr = els.tableBody.querySelector(`tr[data-npsn="${npsn}"]`);
    if (tr && tr.classList.contains('hidden')) continue;
    lines.push([
      row.npsn, row.nama, row.bentuk, row.status, row.alamat, row.kelurahan,
      row.kecamatan || row.kecamatanNama, row.kabKota, row.provinsi, row.telepon, row.email, row.website, row.akreditasi,
    ]);
  }
  if (lines.length <= 1) return;
  const csv = lines.map((line) => line.map(csvField).join(',')).join('\r\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const wilayah = (els.kabSelect.selectedOptions[0]?.textContent || 'sekolah').trim();
  const tanggal = new Date().toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = url;
  a.download = `sekolah_${slugify(wilayah)}_${tanggal}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/* ---------- Dialog detail ---------- */

function openDetailDialog(npsn) {
  const row = state.rows.get(npsn);
  if (!row) return;
  els.detailDialogTitle.textContent = row.nama;

  const fields = [
    ['NPSN', row.npsn],
    ['Bentuk pendidikan', row.bentuk],
    ['Status', row.status],
    ['Alamat', row.alamat],
    ['Kelurahan/Desa', row.kelurahan],
    ['Kecamatan', row.kecamatan || row.kecamatanNama],
    ['Kab/Kota', row.kabKota],
    ['Provinsi', row.provinsi],
    ['Telepon', row.telepon],
    ['Email', row.email],
    ['Website', row.website],
    ['Operator', row.operator],
    ['Akreditasi', row.akreditasi],
    ['Naungan', row.naungan],
    ['Kementerian pembina', row.kementerianPembina],
    ['No. SK pendirian', row.noSkPendirian],
    ['Tanggal SK pendirian', row.tglSkPendirian],
    ['No. SK operasional', row.noSkOperasional],
    ['Tanggal SK operasional', row.tglSkOperasional],
    ['Luas tanah', row.luasTanah],
    ['Akses internet', row.aksesInternet],
    ['Sumber listrik', row.sumberListrik],
  ];

  let html = fields
    .filter(([, v]) => v)
    .map(
      ([label, value]) => `<div class="flex items-start justify-between gap-4 py-1.5 border-b border-black/5 last:border-0">
        <dt class="text-ink-secondary shrink-0">${esc(label)}</dt>
        <dd class="text-right font-medium break-words">${esc(value)}</dd>
      </div>`
    )
    .join('');

  if (row.lintang && row.bujur) {
    const mapUrl = `https://www.google.com/maps?q=${encodeURIComponent(row.lintang)},${encodeURIComponent(row.bujur)}`;
    html += `<div class="pt-2"><a href="${esc(mapUrl)}" target="_blank" rel="noopener" class="inline-flex items-center gap-1.5 text-accent text-[13px] hover:underline">
      <span data-icon="mapPin" class="w-3.5 h-3.5 block"></span>Buka lokasi di peta</a></div>`;
  }
  if (row.kontakStatus !== 'selesai') {
    html += `<p class="text-[12.5px] text-ink-tertiary pt-2">Kontak &amp; profil lengkap belum diambil untuk sekolah ini. Gunakan tombol "Ambil kontak &amp; website" untuk melengkapinya.</p>`;
  } else if (row.pelengkap && row.pelengkap.length) {
    const labelMap = { telepon: 'Telepon', email: 'Email', website: 'Website' };
    const daftar = row.pelengkap.map((f) => labelMap[f] || f).join(', ');
    html += `<p class="text-[12.5px] text-ink-tertiary pt-2">${esc(daftar)} pada data ini dilengkapi dari sekolah.devapi.id (API komunitas) karena kosong di data resmi Kemendikdasmen.</p>`;
  }

  els.detailDialogBody.innerHTML = html || '<p class="text-ink-tertiary">Belum ada data tambahan.</p>';
  mountIcons(els.detailDialogBody);
  if (typeof els.detailDialog.showModal === 'function') els.detailDialog.showModal();
}

/* ---------- Inisialisasi ---------- */

document.addEventListener('DOMContentLoaded', () => {
  [
    'topProgress', 'jenjangBox', 'provinsiSelect', 'kabSelect', 'kecSelect', 'scanWarning', 'scanWarningText',
    'mulaiBtn', 'stopBtn', 'progressText', 'statsSection', 'statTotal', 'statTanpaWeb', 'statAdaWeb', 'statAdaKontak',
    'resultsSection', 'searchInput', 'onlyNoWebsiteToggle', 'statusFilterSelect', 'bentukFilterSelect', 'exportBtn',
    'ambilKontakBtn', 'hanyaTampilToggle', 'stopKontakBtn', 'kontakProgressText', 'tableBody', 'tableEmptyState',
    'idleState', 'detailDialog', 'detailDialogTitle', 'detailDialogClose', 'detailDialogBody',
  ].forEach((id) => {
    els[id] = document.getElementById(id);
  });

  mountIcons(document);
  renderJenjangChips();
  loadProvinsi();

  els.jenjangBox.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-jenjang]');
    if (!btn || state.scanRunning) return;
    const id = btn.dataset.jenjang;
    if (state.jenjangSelected.has(id)) {
      if (state.jenjangSelected.size === 1) return;
      state.jenjangSelected.delete(id);
    } else {
      state.jenjangSelected.add(id);
    }
    renderJenjangChips();
    updateMulaiEnabled();
  });

  els.provinsiSelect.addEventListener('change', () => {
    if (els.provinsiSelect.value) {
      loadKabKota(els.provinsiSelect.value);
    } else {
      els.kabSelect.disabled = true;
      els.kabSelect.innerHTML = '<option value="">Pilih provinsi dulu</option>';
      resetKecSelect('Pilih kab/kota dulu');
      updateMulaiEnabled();
    }
  });

  els.kabSelect.addEventListener('change', () => {
    if (els.kabSelect.value) loadKecamatan(els.kabSelect.value);
    else resetKecSelect('Pilih kab/kota dulu');
    updateMulaiEnabled();
  });

  els.kecSelect.addEventListener('change', updateMulaiEnabled);

  els.mulaiBtn.addEventListener('click', runPencarian);
  els.stopBtn.addEventListener('click', () => {
    state.runToken++;
    setScanUiRunning(false);
    setTopProgress(null);
    els.progressText.textContent = 'Pencarian dihentikan.';
  });

  els.ambilKontakBtn.addEventListener('click', runAmbilKontak);
  els.stopKontakBtn.addEventListener('click', () => {
    state.kontakToken++;
    setKontakUiRunning(false);
    setTopProgress(null);
    els.kontakProgressText.textContent = 'Pengambilan kontak dihentikan.';
  });

  els.searchInput.addEventListener('input', debounce(applyFilters, 150));
  els.onlyNoWebsiteToggle.addEventListener('change', applyFilters);
  els.statusFilterSelect.addEventListener('change', applyFilters);
  els.bentukFilterSelect.addEventListener('change', applyFilters);
  els.exportBtn.addEventListener('click', exportCsv);

  els.tableBody.addEventListener('click', (e) => {
    const btn = e.target.closest('.detail-btn');
    if (btn) openDetailDialog(btn.dataset.npsn);
  });

  els.detailDialogClose.addEventListener('click', () => els.detailDialog.close());
  els.detailDialog.addEventListener('click', (e) => {
    if (e.target === els.detailDialog) els.detailDialog.close();
  });
});
