import distance from '@turf/distance';

export function hitungJangkauan(titikKecamatan, koordinat, radiusKm) {
  const count = rows => ({
    kecamatan: rows.length,
    lansia: rows.reduce((total, row) => total + (row.properties.lansia ?? 0), 0),
    tercatat: rows.filter(row => row.properties.lansia !== null).length
  });
  const luar = titikKecamatan.filter(feature => feature.properties.luar_jangkauan);
  const jarak = luar.map(feature => ({
    feature, km: distance(koordinat, feature.geometry.coordinates, { units: 'kilometers' })
  }));
  const baru = jarak.filter(({ km }) => km <= radiusKm);
  const baruIds = new Set(baru.map(({ feature }) => feature.id));
  return {
    sebelum: count(luar),
    sesudah: count(luar.filter(feature => !baruIds.has(feature.id))),
    baru: count(baru.map(({ feature }) => feature)),
    kecamatanBaru: baru.sort((a, b) => a.km - b.km).map(({ feature, km }) => ({
      kode: feature.id, nama: feature.properties.nama, km, lansia: feature.properties.lansia
    }))
  };
}
