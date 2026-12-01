import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import AdmZip from 'adm-zip';
import { parse } from 'csv-parse/sync';
import proj4 from 'proj4';
import { parseDbf, parseShp } from 'shpjs';
import wkx from 'wkx';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = process.argv[2] ?? [
  'ProjekAkhirSIG', 'ProjekAkhirSIG.zip', 'Data Pringcare'
].map(name => path.join(root, name)).find(existsSync);

if (!source) throw new Error('Folder atau ZIP ProjekAkhirSIG tidak ditemukan.');
const zip = statSync(source).isFile() ? new AdmZip(source) : null;
const prefix = zip?.getEntry('ProjekAkhirSIG/') ? 'ProjekAkhirSIG/' : '';
const work = mkdtempSync(path.join(tmpdir(), 'pringcare-gpkg-'));
const spatial = '01_Data_Spasial/';
const tables = '02_Tabel_Data/';
const docs = '03_Metadata_dan_Dokumentasi/';
const destination = path.join(root, 'data');

function read(name) {
  if (zip) return zip.getEntry(prefix + name)?.getData();
  const file = path.join(source, name);
  return existsSync(file) ? readFileSync(file) : undefined;
}

function list(folder) {
  if (zip) return zip.getEntries().filter(entry => !entry.isDirectory && entry.entryName.startsWith(prefix + folder))
    .map(entry => entry.entryName.slice(prefix.length));
  const directory = path.join(source, folder);
  return existsSync(directory) ? readdirSync(directory).map(name => folder + name) : [];
}

function requireFile(name) {
  const content = read(name);
  if (!content) throw new Error(`Berkas sumber tidak ditemukan: ${name}`);
  return content;
}

function csv(name, numeric, required, nullable = []) {
  const rows = parse(requireFile(tables + name), {
    columns: true, bom: true, skip_empty_lines: true, trim: true
  });
  if (!rows.length || required.some(column => !Object.hasOwn(rows[0], column))) {
    throw new Error(`Kolom wajib tidak ditemukan di ${name}: ${required.join(', ')}`);
  }
  return rows.map(row => {
    for (const column of numeric) {
      if (!Object.hasOwn(row, column)) continue;
      if (row[column] === '' && nullable.includes(column)) {
        row[column] = null;
        continue;
      }
      if (row[column] === '' || !Number.isFinite(Number(row[column]))) {
        throw new Error(`Nilai numerik tidak valid pada ${name} (${column}).`);
      }
      row[column] = Number(row[column]);
    }
    return row;
  });
}

proj4.defs('EPSG:32748', '+proj=utm +zone=48 +south +datum=WGS84 +units=m +no_defs');
const envelopeBytes = [0, 32, 48, 48, 64];
const quoteIdentifier = value => '"' + value.replaceAll('"', '""') + '"';

function geopackage(file) {
  const bytes = read(spatial + file);
  if (!bytes) return null;
  const local = path.join(work, file);
  writeFileSync(local, bytes);
  const db = new DatabaseSync(local, { readOnly: true });
  try {
    const layer = db.prepare(`SELECT table_name, column_name, srs_id FROM gpkg_geometry_columns
      WHERE srs_id IN (4326, 32748) ORDER BY srs_id = 4326 DESC LIMIT 1`).get();
    if (!layer) throw new Error(`CRS WGS 84/UTM 48S tidak ditemukan di ${file}.`);
    const rows = db.prepare(`SELECT * FROM ${quoteIdentifier(layer.table_name)}`).all();
    const reproject = values => typeof values[0] === 'number'
      ? proj4('EPSG:32748', 'EPSG:4326', values.slice(0, 2))
      : values.map(reproject);
    return rows.map(row => {
      const { [layer.column_name]: bytes, ...properties } = row;
      const buffer = Buffer.from(bytes);
      const offset = 8 + envelopeBytes[(buffer[3] >> 1) & 7];
      if (buffer.toString('ascii', 0, 2) !== 'GP' || !Number.isInteger(offset)) {
        throw new Error(`Header geometri tidak valid di ${file}.`);
      }
      const geometry = wkx.Geometry.parse(buffer.subarray(offset)).toGeoJSON();
      if (layer.srs_id === 32748) geometry.coordinates = reproject(geometry.coordinates);
      return { type: 'Feature', geometry, properties };
    });
  } finally {
    db.close();
  }
}

function shapefile(file) {
  const stem = file.slice(0, -4);
  const geometries = parseShp(requireFile(file), requireFile(stem + '.prj').toString('utf8'));
  const properties = parseDbf(requireFile(stem + '.dbf'), read(stem + '.cpg')?.toString('utf8').trim());
  if (geometries.length !== properties.length) throw new Error(`SHP dan DBF tidak cocok: ${file}`);
  return geometries.map((geometry, index) => ({ type: 'Feature', geometry, properties: properties[index] }));
}

const populationColumns = Array.from({ length: 6 }, (_, index) => `lan_${index + 2021}`);
const commonNumeric = [
  ...populationColumns, 'luas_km2', 'kpd_lansia', 'jarak_rsu', 'waktu_mnt', 'lan_tdmpk',
  'skor_kpd', 'skor_waktu', 'skor_akses', 'rank_kec', 'sim_wkt_p', 'sim_tdmpk', 'sim_skor'
];

const point = (lon, lat) => ({ type: 'Point', coordinates: [lon, lat] });
const locate = (features, district) => features.find(feature => feature.properties.kecamatan === district);
const sourceText = name => requireFile(docs + name).toString('utf8').trim();

try {
  const pekonFile = 'data_lansia_pekon_2021_2026.csv';
  const pekonRows = read(tables + pekonFile) ? csv(pekonFile, [
    ...commonNumeric, 'id_pekon', 'lon', 'lat', 'utm_x', 'utm_y', 'rank_prio', 'waktu_pnc'
  ], ['kd_bps', 'nm_pekon', 'kecamatan', 'lon', 'lat', 'prioritas', ...commonNumeric], populationColumns) : [];
  const rekap = csv('rekapitulasi_prioritas_9_kecamatan.csv', [
    ...commonNumeric, 'id_kec', 'jml_pekon', 'pekon_luar', 'p1_kritis', 'p2_tinggi', 'p3_sedang', 'p4_rendah'
  ], ['kd_bps', 'kecamatan', 'rank_kec', ...populationColumns]);
  const skenario = csv('skenario_pos_intervensi.csv', [
    'id_pos', 'lon', 'lat', 'utm_x', 'utm_y', 'jml_pekon', 'lan_cakup', 'lan_tolong',
    'wkt_sebelm', 'wkt_sesudh', 'unit_ambln'
  ], ['kd_pos', 'nm_pos', 'lon', 'lat', 'jns_inter']);
  const boundaries = geopackage('batas_kecamatan_pringsewu.gpkg')
    ?? shapefile(spatial + 'shp_batas_kecamatan/batas_kecamatan_utm48s.shp');
  const centers = geopackage('titik_kecamatan_pringsewu.gpkg');
  const rsu = geopackage('rsu_rujukan_pringsewu.gpkg');
  const positions = geopackage('pos_intervensi_pringsewu.gpkg');
  if (boundaries.length !== 9 || centers?.length !== 9 || rsu?.length !== 4 || positions?.length !== 6) {
    throw new Error('Periksa jumlah geometri sumber (9 batas, 9 titik kecamatan, 4 RSU, 6 pos).');
  }

  const pekonShapes = list(spatial + 'shp_titik_pekon/').filter(name => /\.shp$/i.test(name)).flatMap(shapefile);
  const shapeByCode = new Map(pekonShapes.map(shape => [String(shape.properties.kd_bps), shape.geometry]));
  const pekon = pekonRows.map(properties => ({
    type: 'Feature',
    id: properties.kd_bps,
    geometry: shapeByCode.get(properties.kd_bps) ?? point(properties.lon, properties.lat),
    properties
  }));
  const kecamatan = boundaries.map(feature => {
    const center = locate(centers, feature.properties.kecamatan);
    if (!center) throw new Error(`Titik kecamatan tidak ditemukan: ${feature.properties.kecamatan}`);
    const { properties } = center;
    return {
      ...feature,
      id: properties.kd_bps,
      properties: { ...properties, titik: center.geometry.coordinates }
    };
  });
  const titik_kecamatan = centers.map(feature => ({ ...feature, id: feature.properties.kd_bps }));
  const hospitals = rsu.map(feature => ({ ...feature, id: feature.properties.kd_sirs }));
  const pos = positions.map(feature => ({
    ...feature,
    id: feature.properties.kd_pos,
    properties: { ...feature.properties, radius_km: 5, asal: 'sumber' }
  }));

  const districtNames = new Set(kecamatan.map(feature => feature.properties.kecamatan));
  if (kecamatan.some(district => !rekap.some(row => row.kd_bps === district.id)) ||
      pos.some(feature => !skenario.some(row => row.kd_pos === feature.id)) ||
      pekon.some(feature => !districtNames.has(feature.properties.kecamatan))) {
    throw new Error('Kunci penggabungan CSV dan data spasial tidak cocok.');
  }

  function validateCoordinates(coords) {
    return typeof coords[0] === 'number'
      ? coords.length === 2 && coords[0] > 103 && coords[0] < 106 && coords[1] > -7 && coords[1] < -3
      : coords.length > 0 && coords.every(validateCoordinates);
  }
  if (new Set(titik_kecamatan.map(feature => feature.id)).size !== 9 ||
      titik_kecamatan.some(feature => feature.geometry.type !== 'Point')) {
    throw new Error('GeoPackage titik kecamatan harus memuat satu titik untuk setiap kode kecamatan.');
  }
  for (const feature of [...kecamatan, ...titik_kecamatan, ...pekon, ...hospitals, ...pos]) {
    if (!validateCoordinates(feature.geometry.coordinates)) {
      throw new Error(`Geometri bukan koordinat WGS 84 Pringsewu: ${feature.id}`);
    }
  }

  mkdirSync(destination, { recursive: true });
  for (const [layer, features] of Object.entries({ kecamatan, titik_kecamatan, pekon, rsu: hospitals, pos_intervensi: pos })) {
    writeFileSync(path.join(destination, layer + '.geojson'), JSON.stringify({ type: 'FeatureCollection', features }) + '\n');
  }
  writeFileSync(path.join(destination, 'referensi.json'), JSON.stringify({
    rekap, skenario, catatan: sourceText('CATATAN_ANALISIS_DAN_SIMULASI.txt'),
    metadata: sourceText('METADATA_SUMBER_DATA.txt'),
    pekonGeometry: !pekon.length ? null : pekonShapes.length ? 'Shapefile pekon dan koordinat CSV' : 'Koordinat WGS 84 pada CSV pekon'
  }, null, 2) + '\n');
  console.log(`Konversi selesai: ${kecamatan.length} batas dan ${titik_kecamatan.length} titik kecamatan, ${hospitals.length} RSU, ${pos.length} pos.`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
