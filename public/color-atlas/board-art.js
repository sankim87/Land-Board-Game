// Spacing and hit targets use the same axial projection as the visible tile faces.
const BOARD_TILT = 0.77;
const BOARD_MATERIALS = {
  coral:   { wash: '#ff885b', rim: '#ffad8a', side: '#9e402e' },
  cobalt:  { wash: '#599ff4', rim: '#99bcf5', side: '#234e86' },
  gold:    { wash: '#ffd348', rim: '#ffe5a4', side: '#a76b24' },
  emerald: { wash: '#54ca88', rim: '#b0df9f', side: '#316b4b' },
  violet:  { wash: '#c391df', rim: '#d8b6e7', side: '#66466f' },
  neutral: { wash: '#fff3d9', rim: '#fff0cc', side: '#b5a37e' },
};

function hexVertices(cx, cy, size) {
  return Array.from({length: 6}, (_, i) => {
    const angle = Math.PI * (i / 3 - 1 / 6);
    return [cx + size * Math.cos(angle), cy + size * Math.sin(angle) * BOARD_TILT];
  });
}

function pointsText(points) {
  return points.map(([x, y]) => x.toFixed(2) + ',' + y.toFixed(2)).join(' ');
}

function boardArtDefs() {
  const stocks = Object.keys(BOARD_MATERIALS);
  const patterns = [...stocks, ...stocks.filter(id => id !== 'neutral').map(id => id + '-plain')];
  return `<defs>
    ${patterns.map(id => `<pattern id="stock-${id}" width="1" height="1" viewBox="0 0 100 100" preserveAspectRatio="none">
      <image href="assets/board/${id}.webp" width="100" height="100" preserveAspectRatio="none"/></pattern>`).join('')}
    <radialGradient id="impression-fade"><stop offset=".65" stop-color="white"/><stop offset="1" stop-color="black"/></radialGradient>
    <mask id="impression-edge" maskContentUnits="objectBoundingBox"><rect width="1" height="1" fill="url(#impression-fade)"/></mask>
    <pattern id="cliff-grain" patternUnits="userSpaceOnUse" width="29" height="24"><image href="assets/board/neutral.webp" width="29" height="24" preserveAspectRatio="none"/></pattern>
    <filter id="cast" x="-30%" y="-100%" width="170%" height="300%"><feGaussianBlur stdDeviation="1.25"/></filter>
    <radialGradient id="contact"><stop stop-color="#44311d" stop-opacity=".6"/><stop offset="1" stop-color="#44311d" stop-opacity="0"/></radialGradient>
    <radialGradient id="capital-light"><stop stop-color="#ffde48" stop-opacity=".8"/><stop offset="1" stop-color="#ffeb69" stop-opacity="0"/></radialGradient>
    <filter id="shoal-shadow" x="-20%" y="-20%" width="140%" height="155%"><feGaussianBlur stdDeviation="3"/></filter>
    </defs>`;
}

// Stitch only exposed edges. This follows the indented coastline on the larger board too.
function shoreline(tiles, size) {
  const edges = new Map();
  const directions = [[1,0],[0,1],[-1,1],[-1,0],[0,-1],[1,-1]];
  const key = ([x,y]) => Math.round(x * 100) + ',' + Math.round(y * 100);
  for (const tile of tiles.values()) {
    const corners = hexVertices(...hexToPixel(tile.q, tile.r, size), size);
    directions.forEach(([q,r], i) => {
      if (!tiles.has(hexKey(tile.q + q, tile.r + r))) {
        const start = corners[i];
        edges.set(key(start), {start, end: corners[(i + 1) % 6]});
      }
    });
  }
  const boundary = [];
  let edge = edges.values().next().value;
  while (edge) {
    boundary.push(edge.start);
    edges.delete(key(edge.start));
    edge = edges.get(key(edge.end));
  }
  // Clip the hard corners of the substrate and vary the cut independently of the tile grid.
  const rim = [];
  boundary.forEach(([x,y], i) => {
    const [nx, ny] = boundary[(i+1) % boundary.length];
    for (const t of [.12, .46, .84]) {
      const px = x + (nx-x)*t, py = y + (ny-y)*t;
      const inset = 4 + 2*Math.sin(i*3.7+t*5);
      const length = Math.hypot(px,py);
      rim.push([px + px/length*inset, py + py/length*inset + 3]);
    }
  });
  return rim;
}

function renderShore(tiles, size) {
  const rim = shoreline(tiles, size);
  const stratum = rim.map(([x,y],i) => [x * 1.008 + Math.sin(i*3.1)*1.5, y + size*.29 + Math.cos(i*1.8)*1.7]);
  const foot = rim.map(([x,y],i) => [x * 1.017 + Math.sin(i*2.8)*1.8, y + size*.52 + Math.sin(i*2.1)*1.8]);
  const surf = pointsText(foot);
  let result = `<g pointer-events="none"><polygon points="${surf}" fill="#067b83" stroke="#007a82" stroke-width="5" opacity=".45" transform="translate(3 4)" filter="url(#shoal-shadow)"/>
    <polygon points="${surf}" fill="#e6edcd" stroke="#a6e6d5" stroke-width="4" stroke-linejoin="round"/>
    <polygon points="${surf}" fill="#cfbd98" stroke="#fff4d4" stroke-width="1.4" stroke-linejoin="round"/>`;
  for (let i = 0; i < rim.length; i++) {
    const j = (i+1) % rim.length;
    const right = rim[j][0] > rim[i][0];
    const upper = right ? ['#c5ad85','#dcbd8e','#cbb18a'] : ['#f0d6a9','#fae1b3','#e5c691'];
    const lower = right ? ['#b7a48a','#ceba99','#af9980'] : ['#e4ceae','#f2dec1','#d7c09d'];
    result += `<polygon points="${pointsText([stratum[i],stratum[j],foot[j],foot[i]])}" fill="${lower[i%3]}"/>
      <polygon points="${pointsText([rim[i],rim[j],stratum[j],stratum[i]])}" fill="${upper[i%3]}"/>`;
  }
  result += `<polygon points="${surf}" fill="url(#cliff-grain)" style="mix-blend-mode:multiply" opacity=".5"/>
    <polygon points="${pointsText(rim)}" fill="url(#stock-neutral)" stroke="#f5dfb2" stroke-width="1.5" stroke-linejoin="round"/>`;
  // Small beach outcrops interrupt the otherwise regular silhouette.
  const sites = [[-.92,-.16],[.80,-.5],[-.62,.8],[.71,.7]];
  for (const [index,[dx,dy]] of sites.entries()) {
    const [x,y] = foot.reduce((best,p) => (p[0]*dx+p[1]*dy > best[0]*dx+best[1]*dy ? p : best));
    const w = size * (index%2 ? .76 : .63);
    result += `<ellipse cx="${x}" cy="${y+1}" rx="${w*.57}" ry="${w*.14}" fill="none" stroke="#ccf6e5" opacity=".8"/>
      <image href="assets/board/rock-${index%3}.webp" x="${x-w/2}" y="${y-w*.5}" width="${w}" height="${w*.65}"/>`;
  }
  return result + '</g>';
}

function renderTileFace(tile, cx, cy, size, owner) {
  const id = owner?.id || 'neutral';
  const stock = owner && tile.terrain !== 'MEADOW' ? id + '-plain' : id;
  const material = BOARD_MATERIALS[id];
  const face = hexVertices(cx, cy, size - .65);
  const skirt = face.map(([x,y]) => [x,y+size*.14]);
  // The corner impression is part of the floor, so a moving piece can occlude it naturally.
  const impression = owner && tile.terrain !== 'MEADOW'
    ? `<image href="assets/board/${id}.webp" x="${cx+size*.17}" y="${cy+size*.12}" width="${size*.56}" height="${size*.46}" preserveAspectRatio="none" mask="url(#impression-edge)"/>`
    : '';
  return `<polygon points="${pointsText(skirt)}" fill="${material.side}" stroke="${material.side}" stroke-width=".8"/>
    <polygon points="${pointsText(face)}" fill="url(#stock-${stock})" stroke="${material.side}" stroke-width=".8"/>
    <polygon points="${pointsText(face)}" fill="${material.wash}" opacity=".24"/>
    <polyline points="${pointsText([face[3],face[4],face[5],face[0]])}" fill="none" stroke="${material.rim}" opacity=".85" stroke-width="1.25"/>${impression}`;
}

function renderMiniature(tile, cx, cy, size, owner) {
  const terrain = tile.terrain.toLowerCase();
  if (terrain === 'meadow' && owner) return '';
  const scale = {capital:1.83, landmark:1.38, crystal:1.45, base:1.25, meadow:.76};
  const h = size * scale[terrain];
  const floor = cy + size * (terrain === 'capital' ? .37 : .27);
  let piece = `<ellipse cx="${cx+h*.18}" cy="${floor-size*.14}" rx="${h*.41}" ry="${h*.12}" transform="rotate(-9 ${cx+h*.18} ${floor-size*.14})" fill="#403620" opacity=".24" filter="url(#cast)"/>
    <ellipse cx="${cx+size*.10}" cy="${floor-size*.04}" rx="${h*.50}" ry="${size*.18}" fill="url(#contact)"/>`;
  if (terrain === 'capital') {
    piece += `<ellipse cx="${cx}" cy="${cy-h*.18}" rx="${h*.68}" ry="${h*.47}" fill="url(#capital-light)"/>`;
  }
  piece += `<image href="assets/pieces/${terrain}.webp" x="${cx-h/2}" y="${floor-h}" width="${h}" height="${h}" preserveAspectRatio="xMidYMax meet"/>`;
  return piece;
}
