import { $, badge, esc, fmt, icon, pct } from './format.js';
import { createMap } from './peta.js';
import { createTrend } from './grafik.js';
import { hitungJangkauan } from './jangkauan.js';

const state = {
  year: 2026, summary: null, districtPoints: [], positions: [],
  selected: null, placing: false, draft: null, deleteId: null
};
let requested = 0;
let toastTimer;
let map;
let renderTrend;

async function api(path, { method = 'GET', body } = {}) {
  const response = await fetch('/api' + path, {
    method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error ?? 'Permintaan gagal. Coba lagi.');
  }
  return response.status === 204 ? null : response.json();
}

function message(element, text) {
  element.textContent = text ?? '';
  element.hidden = !text;
}

function toast(text) {
  clearTimeout(toastTimer);
  message($('toast'), text);
  toastTimer = setTimeout(() => message($('toast'), ''), 4500);
}

function refreshYears() {
  const years = state.summary.tahun_tersedia;
  const node = $('year-buttons');
  if (years.length <= 8) {
    node.innerHTML = years.map(year => `<button type="button" data-year="${year}" aria-pressed="${year === state.year}">${year}</button>`).join('');
  } else {
    node.innerHTML = `<select id="year-select" aria-label="Tahun analisis">${years.map(year =>
      `<option value="${year}" ${year === state.year ? 'selected' : ''}>${year}</option>`).join('')}</select>`;
  }
}

function renderKpi() {
  const { ringkasan: kpi, tren, kecamatan } = state.summary;
  const previous = tren[state.year - 1];
  const partial = kpi.kecamatan_tercatat < kpi.jumlah_kecamatan;
  const fullPrevious = state.year <= 2026;
  const growth = previous > 0 && !partial && fullPrevious ? (kpi.total_lansia - previous) / previous : null;
  $('kpi-total').textContent = fmt(kpi.total_lansia);
  $('kpi-kecamatan-luar').textContent = fmt(kpi.kecamatan_luar);
  $('kpi-luar').textContent = fmt(kpi.lansia_luar);
  $('kpi-prioritas').textContent = kpi.prioritas_utama;
  $('kpi-total-note').innerHTML = growth === null
    ? (partial ? `${fmt(kpi.kecamatan_tercatat)} dari ${fmt(kpi.jumlah_kecamatan)} kecamatan tercatat` : 'Di Kabupaten Pringsewu')
    : `<span class="growth ${growth < 0 ? 'negative' : ''}">${icon(growth < 0 ? 'trending-down' : 'trending-up')}${growth > 0 ? '+' : ''}${pct(growth)}</span> dibanding ${state.year - 1}`;
  $('kpi-prioritas-note').innerHTML = `<span class="priority-flag" aria-hidden="true"></span> Skor akses ${fmt(kecamatan[0].skor)} / 100`;
  const partialMessage = `Tahun ${state.year} memuat data ${fmt(kpi.kecamatan_tercatat)} dari ${fmt(kpi.jumlah_kecamatan)} kecamatan. Angka lansia dihitung dari data yang sudah tersedia.`;
  message($('year-status'), partial ? partialMessage : '');
  $('map-count').textContent = `${fmt(state.districtPoints.length)} titik kecamatan`;
}

function renderRanks() {
  $('rank-body').innerHTML = state.summary.kecamatan.map(row => `
    <tr>
      <td><span class="rank-number ${row.peringkat === 1 ? 'leading' : ''}">${row.peringkat}</span></td>
      <td><button type="button" class="row-link" data-code="${esc(row.kode)}">${esc(row.nama)}</button></td>
      <td><span class="score ${badge(row.kelas)}">${fmt(row.skor)}</span></td>
    </tr>`).join('');
}

function setDistrictOptions() {
  const districts = [...state.summary.kecamatan].sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
  for (const id of ['trend-district', 'input-district']) {
    const select = $(id);
    const value = select.value;
    const first = id === 'input-district' ? '' : select.options[0].outerHTML;
    select.innerHTML = first + districts.map(row => `<option value="${esc(row.kode)}">${esc(row.nama)}</option>`).join('');
    if (Array.from(select.options).some(option => option.value === value)) select.value = value;
  }
}

function renderAccess() {
  const name = $('access-search').value.trim().toLocaleLowerCase('id');
  const priority = $('access-class').value;
  const rows = state.summary.kecamatan.filter(row =>
    (!priority || row.kelas === priority) && row.nama.toLocaleLowerCase('id').includes(name));
  $('access-body').innerHTML = rows.map(row => `
    <tr><td><button type="button" class="row-link" data-code="${esc(row.kode)}">${esc(row.nama)}</button></td>
      <td><span class="pill ${badge(row.kelas)}">${fmt(row.waktu_mnt)} menit</span></td><td>${fmt(row.lansia)}</td></tr>
  `).join('') || '<tr><td colspan="3" class="empty-row">Kecamatan tidak ditemukan.</td></tr>';
}

function findArea(id) {
  return state.summary.kecamatan.find(row => row.kode === id);
}

function highlightRank() {
  document.querySelectorAll('[data-code]').forEach(button => {
    const selected = button.dataset.code === state.selected;
    button.closest('tr').classList.toggle('selected', selected);
    if (selected) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  });
}

function renderDetails() {
  const area = findArea(state.selected);
  $('detail').hidden = !area;
  if (!area) return;
  $('detail-type').textContent = `Kecamatan · ${state.year}`;
  $('detail-title').textContent = area.nama;
  $('detail-content').innerHTML = `
    <dl class="detail-metrics">
      <div><dt>Populasi lansia</dt><dd>${fmt(area.lansia)} jiwa</dd></div>
      <div><dt>Kepadatan lansia</dt><dd>${fmt(area.kepadatan)} jiwa/km²</dd></div>
      <div><dt>Jarak ke RSU terdekat</dt><dd>${fmt(area.jarak_rsu)} km</dd></div>
      <div><dt>Waktu tempuh</dt><dd>${fmt(area.waktu_mnt)} menit</dd></div>
    </dl>
    <div class="detail-notes">
      <p><strong>RSU terdekat</strong> · ${esc(area.rsu_dekat)}</p>
      <p><strong>Status jangkauan titik kecamatan</strong> · ${esc(area.status_jangkauan)}</p>
      <p><strong>Prioritas</strong> · <span class="pill ${badge(area.kelas)}">${esc(area.kelas)}</span> · Skor ${fmt(area.skor)} / 100</p>
      <p><strong>Rekomendasi</strong> · ${esc(area.rekomendasi)}</p>
      ${area.lay_mobile && area.pos_inter !== 'INTI-RSU' ? `<p><strong>Skenario arsip</strong> · ${esc(area.pos_inter)} · ${esc(area.lay_mobile)}</p>` : ''}
    </div>
    <h3>Populasi lansia per tahun</h3>
    <div class="detail-series">${state.summary.tahun_tersedia.map(year =>
      `<span class="${year === state.year ? 'selected' : ''}">${year}<strong>${fmt(area.seri[year])}</strong></span>`).join('')}</div>`;
}

function focusArea(id, openDetails = false) {
  state.selected = id;
  highlightRank();
  renderDetails();
  if (openDetails) {
    $('detail').scrollIntoView({ block: 'start' });
    $('detail-title').focus({ preventScroll: true });
  }
}

function updateTrend() {
  if (state.summary) renderTrend(state.summary, $('trend-district').value, $('trend-metric').value);
}

function coverageLabel(tahun, result) {
  const population = result.tercatat || !result.kecamatan ? result.lansia : null;
  return `${fmt(result.kecamatan)} titik kecamatan baru terjangkau · ${fmt(population)} lansia di kecamatan tersebut · ${tahun}`;
}

function renderScenarios() {
  const saved = state.positions.filter(feature => feature.properties.asal === 'simulasi');
  $('scenario-list').innerHTML = saved.map(feature => {
    const p = feature.properties;
    return `<div class="scenario-item">
      <div><button type="button" class="row-link" data-scenario="${esc(feature.id)}">${esc(p.nm_pos)}</button>
      <p>${esc(p.jns_inter)} · ${fmt(p.radius_km)} km · ${esc(coverageLabel(p.tahun, p.hasil.baru))}</p></div>
      <button type="button" class="button outline icon-button" data-delete="${esc(feature.id)}" aria-label="Hapus ${esc(p.nm_pos)}">${icon('trash-2')}</button>
    </div>`;
  }).join('') || '<p class="scenario-empty">Belum ada skenario tersimpan. Enam rencana pos dari arsip tersedia pada layer peta.</p>';
}

async function loadYear(year) {
  const request = ++requested;
  const initial = !state.summary;
  message($('load-error'), '');
  $('year-buttons').setAttribute('aria-busy', 'true');
  try {
    const query = `?tahun=${year}`;
    const [summary, districts, points, hospitals, positions] = await Promise.all([
      api('/rekap' + query), api('/spatial/kecamatan' + query), api('/spatial/titik_kecamatan' + query),
      initial ? api('/spatial/rsu') : null, initial ? api('/spatial/pos_intervensi') : null
    ]);
    if (request !== requested) return;
    Object.assign(state, { year: summary.tahun, summary, districtPoints: points.features });
    if (initial) {
      state.positions = positions.features;
      map.renderHospitals(hospitals);
      map.renderPositions(positions);
      renderScenarios();
    }
    map.renderAnalisis(districts, points, initial);
    const focusYear = document.activeElement?.matches('#year-buttons button, #year-select');
    refreshYears();
    if (focusYear) ($('year-select') ?? $('year-buttons').querySelector('[aria-pressed="true"]'))?.focus({ preventScroll: true });
    setDistrictOptions();
    renderKpi();
    renderRanks();
    renderAccess();
    highlightRank();
    renderDetails();
    updateTrend();
  } catch (error) {
    if (request !== requested) return;
    const alert = $('load-error');
    const retry = document.createElement('button');
    retry.className = 'button outline';
    retry.textContent = 'Coba Lagi';
    retry.onclick = () => loadYear(year);
    alert.replaceChildren(`Data gagal dimuat. ${error.message}`, retry);
    alert.hidden = false;
  } finally {
    if (request === requested) $('year-buttons').removeAttribute('aria-busy');
  }
}

function inputPopulation() {
  const area = findArea($('input-district').value);
  const population = area?.seri[$('input-year').value];
  $('input-population').value = population ?? '';
  $('input-current').textContent = population == null ? 'Data tahun ini belum tercatat.' : `Jumlah saat ini ${fmt(population)} jiwa.`;
}

function openInput() {
  if (!state.summary) return toast('Data sedang dimuat.');
  $('input-year').value = state.year;
  if (state.selected) $('input-district').value = state.selected;
  inputPopulation();
  message($('input-error'), '');
  $('input-dialog').showModal();
}

async function savePopulation(event) {
  event.preventDefault();
  const submit = event.currentTarget.querySelector('[type="submit"]');
  submit.disabled = true;
  message($('input-error'), '');
  try {
    const result = await api('/data-lansia', { method: 'POST', body: {
      tingkat: 'kecamatan', kode: $('input-district').value,
      tahun: $('input-year').valueAsNumber, jumlah: $('input-population').valueAsNumber
    } });
    $('input-dialog').close();
    toast(`Data lansia tahun ${result.tahun} tersimpan.`);
    await loadYear(result.tahun);
  } catch (error) {
    message($('input-error'), error.message);
  } finally {
    submit.disabled = false;
  }
}

function setPlacing(active) {
  state.placing = active;
  $('start-simulation').setAttribute('aria-pressed', String(active));
  $('start-simulation').querySelector('span').textContent = active ? 'Batal Simulasi' : 'Simulasi Pos';
  map.setPlacing(active);
}

function startSimulation(event) {
  if (!state.summary) return toast('Data sedang dimuat.');
  const active = event.currentTarget === $('start-simulation-bottom') || !state.placing;
  setPlacing(active);
  if (active) {
    if (!$('layers').hidden) $('layer-toggle').click();
    $('peta-akses').scrollIntoView({ block: 'start' });
    $('map').focus({ preventScroll: true });
  }
}

function renderSimulation() {
  const draft = state.draft;
  const radius = draft.saved ? draft.radius : $('simulation-radius').valueAsNumber;
  const validRadius = Number.isFinite(radius) && radius >= 1 && radius <= 25;
  $('save-simulation').disabled = !validRadius;
  if (!validRadius) {
    $('simulation-results').innerHTML = '<p class="simulation-note">Masukkan radius antara 1 dan 25 km.</p>';
    map.drawPreview(draft.coords, NaN, []);
    return;
  }

  const result = hitungJangkauan(state.districtPoints, draft.coords, radius);
  map.drawPreview(draft.coords, radius, result.kecamatanBaru);
  const missing = result.sebelum.tercatat < result.sebelum.kecamatan;
  $('simulation-results').innerHTML = `
    <div class="simulation-results">
      <h3>Sebelum vs Sesudah Simulasi · ${state.year}</h3>
      <table>
        <thead><tr><th scope="col">Indikator</th><th scope="col">Sebelum</th><th scope="col">Sesudah</th></tr></thead>
        <tbody>
          <tr><td>Titik kecamatan di luar cakupan</td><td>${fmt(result.sebelum.kecamatan)}</td><td>${fmt(result.sesudah.kecamatan)}</td></tr>
          <tr><td>Lansia di kecamatan luar cakupan</td><td>${fmt(result.sebelum.tercatat ? result.sebelum.lansia : null)}</td><td>${fmt(result.sesudah.tercatat || !result.sesudah.kecamatan ? result.sesudah.lansia : null)}</td></tr>
        </tbody>
      </table>
      <p class="simulation-gain">${fmt(result.baru.kecamatan)} titik kecamatan baru terjangkau · ${fmt(result.baru.tercatat || !result.baru.kecamatan ? result.baru.lansia : null)} lansia di kecamatan tersebut</p>
      ${result.kecamatanBaru.length ? `<details><summary>Lihat kecamatan yang titiknya baru terjangkau</summary><ul>${result.kecamatanBaru.map(row =>
        `<li>${esc(row.nama)} · ${fmt(row.km)} km · ${fmt(row.lansia)} lansia</li>`).join('')}</ul></details>` : ''}
      <p class="simulation-note">Radius ${fmt(radius)} km diukur dari pos ke titik perwakilan kecamatan. Populasi adalah total lansia di kecamatan yang titiknya masuk radius.
        ${missing ? 'Angka lansia terbatas pada kecamatan yang sudah memiliki data tahun ini.' : ''}</p>
    </div>`;
}

function openSimulation(coords, feature = null) {
  setPlacing(false);
  const saved = Boolean(feature);
  state.draft = { coords, saved, radius: feature?.properties.radius_km };
  const p = feature?.properties;
  $('simulation-title').textContent = p?.nm_pos ?? 'Simulasi Pos Layanan';
  $('simulation-coordinates').textContent = `${coords[1].toFixed(5)}, ${coords[0].toFixed(5)}${p ? ` · ${p.jns_inter}` : ''}`;
  $('simulation-fields').hidden = saved;
  $('simulation-name').disabled = saved;
  $('simulation-radius').disabled = saved;
  $('simulation-kind').disabled = saved;
  $('save-simulation').hidden = saved;
  $('simulation-form').reset();
  message($('simulation-error'), '');
  renderSimulation();
  if (!$('simulation-dialog').open) $('simulation-dialog').showModal();
}

async function saveSimulation(event) {
  event.preventDefault();
  if (!state.draft || state.draft.saved) return;
  const [lon, lat] = state.draft.coords;
  $('save-simulation').disabled = true;
  message($('simulation-error'), '');
  try {
    const feature = await api('/simulasi-pos', { method: 'POST', body: {
      nama: $('simulation-name').value, jenis: $('simulation-kind').value,
      lon, lat, radius_km: $('simulation-radius').valueAsNumber, tahun: state.year
    } });
    state.positions.push(feature);
    map.renderPositions({ features: state.positions });
    renderScenarios();
    $('simulation-dialog').close();
    map.showPosition(feature.id);
    toast('Skenario pos tersimpan.');
  } catch (error) {
    message($('simulation-error'), error.message);
  } finally {
    $('save-simulation').disabled = false;
  }
}

async function deleteScenario() {
  const id = state.deleteId;
  if (!id) return;
  const submit = $('delete-confirm');
  submit.disabled = true;
  message($('delete-error'), '');
  try {
    await api(`/simulasi-pos/${encodeURIComponent(id)}`, { method: 'DELETE' });
    state.positions = state.positions.filter(position => position.id !== id);
    map.renderPositions({ features: state.positions });
    renderScenarios();
    $('delete-dialog').close();
    toast('Skenario pos dihapus.');
  } catch (error) {
    message($('delete-error'), error.message);
  } finally {
    submit.disabled = false;
  }
}

function setNavigation() {
  const hash = location.hash || '#ringkasan';
  document.querySelectorAll('.nav a').forEach(link => {
    const active = link.getAttribute('href') === hash;
    if (active) {
      link.setAttribute('aria-current', 'location');
      $('breadcrumb-page').textContent = link.textContent.trim();
    } else link.removeAttribute('aria-current');
  });
}

function wireEvents() {
  $('year-buttons').addEventListener('click', event => {
    const year = Number(event.target.closest('[data-year]')?.dataset.year);
    if (year && year !== state.year) loadYear(year);
  });
  $('year-buttons').addEventListener('change', event => loadYear(Number(event.target.value)));

  for (const id of ['rank-body', 'access-body']) {
    $(id).addEventListener('click', event => {
      const target = event.target.closest('[data-code]');
      if (!target) return;
      const { code } = target.dataset;
      focusArea(code);
      if (state.placing) setPlacing(false);
      $('peta-akses').scrollIntoView({ block: 'start' });
      map.showArea(code);
    });
  }
  $('detail-close').addEventListener('click', () => {
    state.selected = null;
    renderDetails();
    highlightRank();
    map.closePopup();
    $('map').focus();
  });
  for (const id of ['trend-district', 'trend-metric']) $(id).addEventListener('change', updateTrend);
  for (const [id, event] of [['access-search', 'input'], ['access-class', 'change']]) {
    $(id).addEventListener(event, () => {
      if (!state.summary) return;
      renderAccess();
      highlightRank();
    });
  }

  $('open-input').addEventListener('click', openInput);
  $('population-form').addEventListener('submit', savePopulation);
  $('input-district').addEventListener('change', inputPopulation);
  $('input-year').addEventListener('input', inputPopulation);
  for (const id of ['open-method', 'footer-method']) $(id).addEventListener('click', () => $('method-dialog').showModal());
  document.querySelectorAll('[data-close]').forEach(button =>
    button.addEventListener('click', () => $(button.dataset.close).close()));
  for (const id of ['start-simulation', 'start-simulation-bottom']) $(id).addEventListener('click', startSimulation);
  $('simulation-form').addEventListener('submit', saveSimulation);
  $('simulation-radius').addEventListener('input', renderSimulation);
  $('simulation-dialog').addEventListener('close', () => {
    state.draft = null;
    map.clearPreview();
  });
  $('scenario-list').addEventListener('click', event => {
    const select = event.target.closest('[data-scenario]');
    const remove = event.target.closest('[data-delete]');
    if (select) {
      const feature = state.positions.find(row => row.id === select.dataset.scenario);
      $('peta-akses').scrollIntoView({ block: 'start' });
      map.showPosition(feature.id);
      openSimulation(feature.geometry.coordinates, feature);
    }
    if (remove) {
      state.deleteId = remove.dataset.delete;
      $('delete-name').textContent = state.positions.find(row => row.id === state.deleteId).properties.nm_pos;
      message($('delete-error'), '');
      $('delete-dialog').showModal();
    }
  });
  $('delete-confirm').addEventListener('click', deleteScenario);
  window.addEventListener('hashchange', setNavigation);
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && state.placing) setPlacing(false);
  });
}

try {
  const basemaps = await api('/peta-dasar').catch(() => ({}));
  map = createMap({
    onFocus: focusArea,
    onDetail: id => focusArea(id, true),
    onPlace: openSimulation,
    onScenario: feature => openSimulation(feature.geometry.coordinates, feature),
    cartoKey: basemaps.carto
  });
  renderTrend = createTrend();
  wireEvents();
  setNavigation();
  loadYear(state.year);
} catch (error) {
  console.error(error);
  message($('load-error'), 'Dashboard gagal dimuat. Muat ulang halaman untuk mencoba lagi.');
}
