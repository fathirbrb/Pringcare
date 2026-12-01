export const $ = id => document.getElementById(id);
const theme = getComputedStyle(document.documentElement);
export const token = name => theme.getPropertyValue(`--${name}`).trim();
const formatter = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const percentFormatter = new Intl.NumberFormat('id-ID', { style: 'percent', maximumFractionDigits: 1 });

export const fmt = value => value == null ? '—' : formatter.format(value);
export const pct = value => percentFormatter.format(value);
export const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);
export const icon = name => `<i class="icon-${name}" aria-hidden="true"></i>`;
export const badge = kelas => kelas === 'Tinggi' ? 'high' : kelas === 'Sedang' ? 'mid' : 'low';
