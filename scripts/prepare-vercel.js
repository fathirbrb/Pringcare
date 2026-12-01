import { copyFileSync, cpSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const modules = path.join(root, 'node_modules');
const output = path.join(root, 'public');

function copy(source, destination) {
  const target = path.join(output, destination);
  mkdirSync(path.dirname(target), { recursive: true });
  copyFileSync(source, target);
}

cpSync(path.join(modules, 'leaflet/dist'), path.join(output, 'vendor/leaflet'), { recursive: true });
for (const filename of ['lucide.css', 'lucide.eot', 'lucide.woff2', 'lucide.woff', 'lucide.ttf', 'lucide.svg']) {
  copy(path.join(modules, 'lucide-static/font', filename), `vendor/lucide/${filename}`);
}
for (const weight of [400, 500, 600, 700, 800]) {
  const css = `latin-${weight}.css`;
  copy(path.join(modules, '@fontsource/inter', css), `vendor/inter/${css}`);
  for (const format of ['woff', 'woff2']) {
    const file = `files/inter-latin-${weight}-normal.${format}`;
    copy(path.join(modules, '@fontsource/inter', file), `vendor/inter/${file}`);
  }
}
copy(path.join(modules, 'chart.js/dist/chart.umd.min.js'), 'vendor/chart.js');
for (const name of ['distance', 'helpers', 'invariant']) {
  copy(path.join(modules, `@turf/${name}/dist/esm/index.js`), `vendor/turf/${name}.js`);
}
for (const name of readdirSync(path.join(root, 'data')).filter(name => name.endsWith('.geojson'))) {
  copy(path.join(root, 'data', name), `data/${name}`);
}
