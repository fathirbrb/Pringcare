import { $, badge, esc, fmt, icon, token } from './format.js';

const densityBreaks = [50, 100, 150];
const colors = [1, 2, 3, 4].map(level => token(`density-${level}`));
const priorities = Object.fromEntries(['high', 'mid', 'low'].map(level => [level, token(`priority-${level}`)]));
const simulation = token('simulation');
const simulationOpacity = Number(token('simulation-opacity'));
const districtStyle = properties => {
  const value = properties.kepadatan;
  const index = densityBreaks.findIndex(limit => value < limit);
  return {
    color: token('brand'), weight: 1.65, opacity: .85, fillOpacity: value == null ? .24 : .72,
    fillColor: value == null ? token('border') : colors[index === -1 ? colors.length - 1 : index]
  };
};

function siteIcon(kind, symbol) {
  const size = kind === 'rsu' ? 25 : 23;
  return L.divIcon({
    className: `site-marker ${kind}`, html: `<span>${icon(symbol)}</span>`,
    iconSize: [size, size], iconAnchor: [size / 2, size / 2], popupAnchor: [0, -size / 2]
  });
}

function popup(title, description, action, onAction) {
  const div = document.createElement('div');
  div.innerHTML = `<strong class="popup-title">${esc(title)}</strong><p>${description}</p>`;
  if (action) {
    const button = document.createElement('button');
    button.className = 'button popup-button';
    button.textContent = action;
    button.onclick = onAction;
    div.append(button);
  }
  return div;
}

export function createMap({ onFocus, onDetail, onPlace, onScenario, cartoKey }) {
  const map = L.map('map', { scrollWheelZoom: false, zoomSnap: .25, zoomDelta: .75, minZoom: 3, maxZoom: 19 });
  map.setView([-5.377, 104.94], 11);
  map.attributionControl.setPrefix(false);
  L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);

  for (const [name, z] of [['districtShapes', 405], ['positionRadii', 410], ['districtPoints', 450], ['labels', 630]]) {
    map.createPane(name).style.zIndex = z;
  }

  const attribution = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
  const basemaps = { osm: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution, className: 'osm-basemap'
  }) };
  if (cartoKey) {
    basemaps.carto = L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png?key={key}', {
      key: encodeURIComponent(cartoKey), maxZoom: 19,
      attribution: attribution + ' &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>'
    });
    $('basemap').querySelector('[value="carto"]').disabled = false;
    $('basemap-note').hidden = true;
  }
  let activeBase = basemaps.osm;
  for (const layer of Object.values(basemaps)) {
    let loaded = false;
    layer.on('loading', () => { loaded = false; });
    layer.on('tileload', () => { loaded = true; $('tile-status').hidden = true; });
    layer.on('load', () => {
      if (activeBase === layer) $('tile-status').hidden = loaded;
    });
  }
  activeBase.addTo(map);
  $('basemap').addEventListener('change', event => {
    map.removeLayer(activeBase);
    activeBase = basemaps[event.target.value];
    $('tile-status').hidden = true;
    activeBase.addTo(map);
  });

  const groups = Object.fromEntries(['district', 'districtPoint', 'rsu', 'pos'].map(key => [key, L.layerGroup().addTo(map)]));
  const preview = L.layerGroup().addTo(map);
  let bounds;
  let placing = false;
  const index = { district: new Map(), districtPoint: new Map(), pos: new Map() };

  const enableLayer = key => {
    groups[key].addTo(map);
    document.querySelector(`[data-layer="${key}"]`).checked = true;
  };
  const fit = () => {
    if (bounds?.isValid()) map.fitBounds(bounds, { paddingTopLeft: [24, 22], paddingBottomRight: [24, 27], maxZoom: 12, animate: false });
  };

  $('map-fit').addEventListener('click', fit);
  $('layer-toggle').addEventListener('click', event => {
    const panel = $('layers');
    panel.hidden = !panel.hidden;
    event.currentTarget.setAttribute('aria-expanded', String(!panel.hidden));
  });
  $('layers').addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      $('layer-toggle').click();
      $('layer-toggle').focus();
    }
  });
  document.querySelectorAll('[data-layer]').forEach(input => input.addEventListener('change', () => {
    const key = input.dataset.layer;
    if (input.checked) enableLayer(key);
    else map.removeLayer(groups[key]);
  }));
  map.on('click', event => {
    if (placing) onPlace([event.latlng.lng, event.latlng.lat]);
    else if (!$('layers').hidden) $('layer-toggle').click();
  });
  map.on('keydown', event => {
    if (placing && event.originalEvent.key === 'Enter') {
      const center = map.getCenter();
      onPlace([center.lng, center.lat]);
    }
  });

  function bindArea(layer, feature, kind) {
    const p = feature.properties;
    const summary = `${fmt(p.lansia)} lansia · ${esc(p.status_jangkauan)}<br>${esc(p.rsu_dekat)} · ${fmt(p.waktu_mnt)} menit`;
    layer.bindPopup(popup(p.nama, summary, 'Lihat detail', () => onDetail(feature.id)));
    layer.on('click', () => {
      if (placing) map.closePopup();
      else onFocus(feature.id);
    });
    index[kind].set(feature.id, layer);
  }

  function renderAnalisis(districts, points, fitInitial = false) {
    for (const key of ['district', 'districtPoint']) {
      groups[key].clearLayers();
      index[key].clear();
    }

    const polygons = L.geoJSON(districts, {
      style: feature => ({ ...districtStyle(feature.properties), pane: 'districtShapes' }),
      onEachFeature: (feature, layer) => {
        bindArea(layer, feature, 'district');
        layer.on('mouseover', () => layer.setStyle({ weight: 2.7 }));
        layer.on('mouseout', () => layer.setStyle(districtStyle(feature.properties)));
      }
    }).addTo(groups.district);

    L.geoJSON(points, {
      pointToLayer: (feature, latlng) => {
        const p = feature.properties;
        const label = document.createElement('span');
        label.textContent = p.nama;
        return L.circleMarker(latlng, {
          pane: 'districtPoints', radius: 7, className: 'district-point',
          color: token('surface'), weight: 2, fillOpacity: 1, fillColor: priorities[badge(p.kelas)]
        }).bindTooltip(label, {
          pane: 'labels', permanent: true, direction: 'top', offset: [0, -9],
          opacity: 1, className: 'district-label'
        });
      },
      onEachFeature: (feature, layer) => bindArea(layer, feature, 'districtPoint')
    }).addTo(groups.districtPoint);

    bounds = polygons.getBounds();
    if (fitInitial) fit();
  }

  function renderHospitals(hospitals) {
    groups.rsu.clearLayers();
    for (const feature of hospitals.features) {
      const p = feature.properties;
      const sirsCode = String(p.kd_sirs);
      const source = /^\d{7}$/.test(sirsCode) ? `https://sirs.kemkes.go.id/fo/home/profile_rs/${sirsCode}` : null;
      const summary = `Kode SIRS ${esc(sirsCode)} · ${esc(p.kelas_rs)}<br>${esc(p.alamat)}
        ${source ? `<br><a href="${source}" target="_blank" rel="noopener noreferrer">Profil SIRS</a>` : ''}`;
      const marker = L.marker(feature.geometry.coordinates.toReversed(), { icon: siteIcon('rsu', 'plus'), title: p.nm_rsu, alt: p.nm_rsu });
      marker.bindPopup(popup(p.nm_rsu, summary)).addTo(groups.rsu);
    }
  }

  function renderPositions(positions) {
    groups.pos.clearLayers();
    index.pos.clear();
    for (const feature of positions.features) {
      const p = feature.properties;
      const coords = feature.geometry.coordinates.toReversed();
      const saved = p.asal === 'simulasi';
      const color = saved ? simulation : token('planned-position');
      const circle = L.circle(coords, {
        radius: p.radius_km * 1_000, pane: 'positionRadii', opacity: .57, color, weight: 1.3,
        className: saved ? 'simulation-radius' : 'planned-radius',
        dashArray: '5 5', fillOpacity: saved ? simulationOpacity : .045, interactive: false
      }).addTo(groups.pos);
      const marker = L.marker(coords, {
        icon: siteIcon(saved ? 'pos saved' : 'pos', p.jns_inter.includes('Ambulans') ? 'ambulance' : 'navigation'),
        title: p.nm_pos, alt: p.nm_pos
      }).addTo(groups.pos);
      const summary = `${esc(p.jns_inter)}<br>Radius ${fmt(p.radius_km)} km · ${saved ? `Skenario ${p.tahun}` : 'Rencana dari arsip'}`;
      marker.bindPopup(popup(p.nm_pos, summary, 'Lihat cakupan', () => onScenario(feature)));
      index.pos.set(feature.id, { marker, circle });
    }
  }

  function showArea(id) {
    const boundary = index.district.get(id);
    const point = index.districtPoint.get(id);
    if (!boundary || !point) return;
    enableLayer('districtPoint');
    map.fitBounds(boundary.getBounds(), { padding: [31, 35], maxZoom: 13, animate: false });
    point.openPopup();
  }

  function showPosition(id) {
    const item = index.pos.get(id);
    if (!item) return;
    enableLayer('pos');
    map.fitBounds(item.circle.getBounds(), { padding: [28, 32], maxZoom: 13, animate: false });
    item.marker.openPopup();
  }

  function drawPreview(coordinates, radius, coveredDistricts) {
    preview.clearLayers();
    const coords = coordinates.toReversed();
    if (Number.isFinite(radius)) {
      L.circle(coords, {
        radius: radius * 1_000, pane: 'positionRadii', color: simulation, weight: 2,
        className: 'simulation-radius', dashArray: '5 4', fillOpacity: simulationOpacity, interactive: false
      }).addTo(preview);
    }
    L.marker(coords, { icon: siteIcon('pos saved', 'map-pin'), interactive: false, keyboard: false }).addTo(preview);
    for (const district of coveredDistricts) {
      const layer = index.districtPoint.get(district.kode);
      L.circleMarker(layer.getLatLng(), {
        radius: 11, pane: 'districtPoints', color: simulation, fill: false, weight: 2, interactive: false
      }).addTo(preview);
    }
  }

  return {
    renderAnalisis, renderHospitals, renderPositions, showArea, showPosition, drawPreview,
    clearPreview: () => preview.clearLayers(),
    closePopup: () => map.closePopup(),
    setPlacing(active) {
      placing = active;
      $('map').classList.toggle('placing', active);
      $('map-message').hidden = !active;
      if (active) map.closePopup();
    }
  };
}
