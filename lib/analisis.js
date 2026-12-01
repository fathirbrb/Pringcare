import { readFileSync } from 'node:fs';

export const layers = {
  kecamatan: JSON.parse(readFileSync(new URL('../data/kecamatan.geojson', import.meta.url), 'utf8')),
  titik_kecamatan: JSON.parse(readFileSync(new URL('../data/titik_kecamatan.geojson', import.meta.url), 'utf8')),
  pekon: JSON.parse(readFileSync(new URL('../data/pekon.geojson', import.meta.url), 'utf8')),
  rsu: JSON.parse(readFileSync(new URL('../data/rsu.geojson', import.meta.url), 'utf8')),
  pos_intervensi: JSON.parse(readFileSync(new URL('../data/pos_intervensi.geojson', import.meta.url), 'utf8'))
};
export const firstYear = 2021;
export const baseYear = 2026;
export const maxYear = 2100;
export const outsideMinutes = 55;
export const validYear = year => Number.isInteger(year) && year >= firstYear && year <= maxYear;
const sum = (rows, get) => rows.reduce((total, row) => total + get(row), 0);
const round = value => Math.round(value * 10) / 10;
const roundExposure = value => value % 1 === 0.5 && Math.floor(value) % 2 === 0
  ? Math.floor(value) : Math.round(value);

export const districts = layers.kecamatan.features;
export const villages = layers.pekon.features;
const villagesByDistrict = new Map(districts.map(district => [
  district.properties.kecamatan, villages.filter(village => village.properties.kecamatan === district.properties.kecamatan)
]));

function yearlyValue(village, year, overrides) {
  return overrides[year]?.[village.id] ?? village.properties[`lan_${year}`] ?? null;
}

function districtPopulation(district, year, overrides) {
  const saved = overrides[year];
  if (saved?.[district.id] != null) return saved[district.id];
  const column = `lan_${year}`;
  const base = district.properties[column] ?? null;
  if (!saved) return base;

  // Penyimpanan versi awal memakai kode pekon, termasuk untuk revisi total kecamatan.
  const revised = villagesByDistrict.get(district.properties.kecamatan)
    .filter(village => saved[village.id] != null);
  if (revised.length === 0) return base;
  return (base ?? 0) + sum(revised, village => saved[village.id] - (village.properties[column] ?? 0));
}

function knownTotal(rows, get) {
  const values = rows.map(get).filter(value => value !== null);
  return values.length ? sum(values, Number) : null;
}

export function listYears(overrides) {
  const last = Math.max(baseYear, ...Object.keys(overrides).map(Number));
  return Array.from({ length: last - firstYear + 1 }, (_, index) => firstYear + index);
}

function coverage(time) {
  if (time > outsideMinutes) return { label: 'Di luar jangkauan', risk: 1 };
  if (time >= 40) return { label: 'Batas kritis', risk: 0.75 };
  if (time >= 25) return { label: 'Jangkauan sekunder', risk: 0.25 };
  return { label: 'Jangkauan primer', risk: 0 };
}

function metrics(properties, population) {
  const density = population === null ? null : population / properties.luas_km2;
  const change = density === null ? 0 : (population - properties.lan_2026) / properties.luas_km2;
  const densityScore = Math.min(100, Math.max(0, properties.skor_kpd + (change * 100) / 150));
  const score = round(Math.min(100, Math.max(0, properties.skor_akses + 0.45 * (densityScore - properties.skor_kpd))));
  const { label, risk } = coverage(properties.waktu_mnt);
  return {
    lansia: population,
    kepadatan: density === null ? null : round(density),
    skor_kepadatan: round(densityScore),
    skor: score,
    status_jangkauan: label,
    luar_jangkauan: risk === 1,
    terdampak_luar: risk === 1 ? population : 0,
    terdampak_berbobot: population === null ? null : roundExposure(population * risk),
    rekomendasi: risk >= 0.75 ? 'Siaga Ambulans Rujukan dan Layanan Kesehatan Bergerak'
      : risk > 0 ? 'Layanan Kesehatan Bergerak' : 'Rujukan langsung ke RSU'
  };
}

function rank(rows) {
  rows.sort((a, b) => b.skor - a.skor || b.waktu_mnt - a.waktu_mnt || a.kode.localeCompare(b.kode));
  return rows.map((row, index) => ({ ...row, peringkat: index + 1 }));
}

export function analyze(year, overrides) {
  const years = listYears(overrides);
  const pekon = rank(villages.map(feature => {
    const p = feature.properties;
    const seri = Object.fromEntries(years.map(year => [year, yearlyValue(feature, year, overrides)]));
    const active = metrics(p, seri[year] ?? null);
    const kode_prioritas = active.skor >= 70 ? 1 : active.skor >= 52 ? 2 : active.skor >= 36 ? 3 : 4;
    return {
      ...p, ...active, kode: feature.id, nama: p.nm_pekon, seri, kode_prioritas,
      kelas: kode_prioritas <= 2 ? 'Tinggi' : kode_prioritas === 3 ? 'Sedang' : 'Rendah'
    };
  }));
  const kecamatan = rank(districts.map(feature => {
    const p = feature.properties;
    const seri = Object.fromEntries(years.map(year => [year, districtPopulation(feature, year, overrides)]));
    const active = metrics(p, seri[year] ?? null);
    return {
      ...p, ...active, seri, kode: feature.id, nama: p.kecamatan,
      kelas: active.luar_jangkauan || active.skor >= 52 ? 'Tinggi' : active.skor >= 40 ? 'Sedang' : 'Rendah'
    };
  }));
  const luar = kecamatan.filter(row => row.luar_jangkauan);
  return {
    tahun: year, tahun_tersedia: years, kecamatan, pekon,
    ringkasan: {
      total_lansia: knownTotal(kecamatan, row => row.lansia),
      jumlah_kecamatan: kecamatan.length,
      kecamatan_tercatat: kecamatan.filter(row => row.lansia !== null).length,
      kecamatan_luar: luar.length,
      lansia_luar: luar.length ? knownTotal(luar, row => row.lansia) : 0,
      prioritas_utama: kecamatan[0].nama
    },
    tren: Object.fromEntries(years.map(year => [year, knownTotal(kecamatan, row => row.seri[year])]))
  };
}

export function hasPopulationArea(tingkat, kode) {
  const features = tingkat === 'pekon' ? villages : districts;
  return features.some(feature => feature.id === kode);
}

export function dynamicLayer(layer, analysis) {
  const data = layer === 'titik_kecamatan' ? analysis.kecamatan : analysis[layer];
  const rows = new Map(data.map(row => [row.kode, row]));
  return {
    type: 'FeatureCollection',
    features: layers[layer].features.map(feature => ({
      ...feature, properties: { ...feature.properties, ...rows.get(feature.id) }
    }))
  };
}
