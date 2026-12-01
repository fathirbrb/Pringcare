import { $, esc, fmt, token } from './format.js';

export function createTrend() {
  const brand = token('brand');
  const surface = token('surface');
  const ticks = { color: token('text-secondary'), font: { family: token('ui-font'), size: 12 } };
  const chart = new Chart($('trend-chart'), {
    type: 'line',
    data: { labels: [], datasets: [{
      label: 'Jumlah lansia', data: [], fill: true, backgroundColor: token('brand-soft'), borderColor: brand,
      borderWidth: 2.5, tension: .24, pointBorderColor: brand, pointBackgroundColor: surface,
      pointBorderWidth: 2, pointHoverRadius: 6, spanGaps: false
    }] },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      layout: { padding: { top: 5, right: 6, bottom: 0 } },
      scales: {
        x: { grid: { display: false }, border: { color: token('border') }, ticks },
        y: { grid: { color: token('border') }, border: { display: false }, ticks: { ...ticks, maxTicksLimit: 5, callback: fmt } }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: token('text'), titleColor: surface, bodyColor: surface,
          padding: 10, cornerRadius: 8,
          callbacks: { label: ctx => `${ctx.dataset.label} · ${fmt(ctx.parsed.y)} ${ctx.dataset.unit}` }
        }
      }
    }
  });

  return (data, districtCode, metric) => {
    const district = data.kecamatan.find(row => row.kode === districtCode);
    const density = metric === 'kepadatan';
    const unit = density ? 'jiwa/km²' : 'jiwa';
    const place = district?.nama ?? 'Kabupaten Pringsewu';
    const area = district?.luas_km2 ?? data.kecamatan.reduce((total, row) => total + row.luas_km2, 0);
    const series = district?.seri ?? data.tren;
    const values = data.tahun_tersedia.map(year => series[year] == null
      ? null : (density ? Number((series[year] / area).toFixed(1)) : series[year]));
    const lastYear = data.tahun_tersedia.at(-1);
    $('trend-caption').textContent = `${place} · ${data.tahun_tersedia[0]}–${lastYear}`;
    $('trend-chart').setAttribute('aria-label', `Grafik ${density ? 'kepadatan' : 'jumlah'} lansia ${place}`);
    chart.data.labels = data.tahun_tersedia;
    Object.assign(chart.data.datasets[0], {
      label: density ? 'Kepadatan lansia' : 'Jumlah lansia', unit, data: values,
      pointRadius: data.tahun_tersedia.map(year => year === data.tahun ? 5 : 3),
      pointBackgroundColor: data.tahun_tersedia.map(year => year === data.tahun ? brand : surface)
    });
    chart.update();
    $('chart-data').innerHTML = `<table><thead><tr><th scope="col">Tahun</th><th scope="col">${esc(chart.data.datasets[0].label)} (${unit})</th></tr></thead>
      <tbody>${data.tahun_tersedia.map((year, index) => `<tr><td>${year}</td><td>${fmt(values[index])}</td></tr>`).join('')}</tbody></table>`;
  };
}
