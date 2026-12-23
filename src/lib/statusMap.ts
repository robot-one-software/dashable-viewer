// The Status Grid as a map: where on Earth each thing is, how the world is
// projected into a box, and which markers merge when they would overlap. Pure
// functions, no React and no Home Assistant connection.
//
// Monitors rarely say where they are, so places are mostly the user's own: a
// name, a spot, and a rule for which tiles belong there. An entity that has a
// latitude and longitude of its own is put there by itself.

import { matcher, type StatusEntity, type StatusTile } from './statusGrid.ts';

export interface StatusPlace {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** Tiles whose name or entity id fits belong here; `*` stands for anything, commas separate alternatives. */
  match?: string;
  /** Tiles that belong here whatever they are called. */
  entities?: string[];
}

// ------------------------------------------------------------ projection
// Miller's cylindrical: straight meridians (so east-west is a plain scale), and
// far less stretch near the poles than Mercator.

const RAD = Math.PI / 180;
export const MAP_SOUTH = -58;
export const MAP_NORTH = 84;
export const millerY = (lat: number): number => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * clamp(lat, -89, 89) * RAD));
export const millerLat = (y: number): number => (2.5 * Math.atan(Math.exp(0.8 * y)) - 0.625 * Math.PI) / RAD;

function clamp(v: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, v)); }

/** The part of the world on show, in degrees. */
export interface MapView { west: number; east: number; south: number; north: number }
export const WORLD_VIEW: MapView = { west: -180, east: 180, south: MAP_SOUTH, north: MAP_NORTH };

export interface MapFrame {
  /** The map's own rectangle inside the box (it keeps its proportions, so the box may have room to spare). */
  x: number; y: number; width: number; height: number;
  /** Pixels per degree of longitude. */
  scale: number;
  view: MapView;
  toXY: (lon: number, lat: number) => { x: number; y: number };
}

/** Fit a view into a box, centred. */
export function mapFrame(view: MapView, width: number, height: number): MapFrame {
  const top = millerY(view.north), bottom = millerY(view.south);
  const across = (view.east - view.west) * RAD, down = top - bottom;
  const unit = Math.max(1e-6, Math.min(width / across, height / down));
  const w = across * unit, h = down * unit;
  const x = (width - w) / 2, y = (height - h) / 2;
  return {
    x, y, width: w, height: h, scale: unit * RAD, view,
    toXY: (lon, lat) => ({ x: x + (lon - view.west) * RAD * unit, y: y + (top - millerY(lat)) * unit }),
  };
}

/**
 * A view that holds every point with room around it, shaped like the box it
 * will be drawn in. Never tighter than `minSpan` degrees across, so a single
 * place does not fill the map with one coastline; never wider than the world.
 */
export function fitView(points: Array<{ lat: number; lon: number }>, aspect: number, options: { pad?: number; minSpan?: number } = {}): MapView {
  const good = points.filter(p => isFinite(p.lat) && isFinite(p.lon));
  if (good.length === 0 || !(aspect > 0)) return WORLD_VIEW;
  const pad = options.pad ?? 0.2, minSpan = (options.minSpan ?? 50) * RAD;
  const worldTop = millerY(MAP_NORTH), worldBottom = millerY(MAP_SOUTH);
  const worldAcross = 360 * RAD, worldDown = worldTop - worldBottom;
  const xs = good.map(p => p.lon * RAD), ys = good.map(p => millerY(clamp(p.lat, MAP_SOUTH, MAP_NORTH)));
  let across = (Math.max(...xs) - Math.min(...xs)) * (1 + pad * 2), down = (Math.max(...ys) - Math.min(...ys)) * (1 + pad * 2);
  across = Math.max(across, minSpan);
  // Grow whichever side is short of the box's shape.
  if (across / Math.max(down, 1e-9) < aspect) across = down * aspect; else down = across / aspect;
  if (across >= worldAcross || down >= worldDown) {
    // As much of the world as the shape allows.
    const scale = Math.min(worldAcross / across, worldDown / down);
    across *= scale; down *= scale;
    if (across >= worldAcross * 0.98 && down >= worldDown * 0.98) return WORLD_VIEW;
  }
  const cx = clamp((Math.max(...xs) + Math.min(...xs)) / 2, -Math.PI + across / 2, Math.PI - across / 2);
  const cy = clamp((Math.max(...ys) + Math.min(...ys)) / 2, worldBottom + down / 2, worldTop - down / 2);
  return { west: (cx - across / 2) / RAD, east: (cx + across / 2) / RAD, south: millerLat(cy - down / 2), north: millerLat(cy + down / 2) };
}

// ------------------------------------------------------------------ land

export type LandRings = Array<Array<[number, number]>>;

/** The rings that reach into a frame, as pixels. */
function projected(rings: LandRings, frame: MapFrame): Array<Array<{ x: number; y: number }>> {
  const out: Array<Array<{ x: number; y: number }>> = [];
  const { view } = frame;
  for (const ring of rings) {
    let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
    for (const [lon, lat] of ring) { if (lon < west) west = lon; if (lon > east) east = lon; if (lat < south) south = lat; if (lat > north) north = lat; }
    if (east < view.west || west > view.east || north < view.south || south > view.north) continue;
    out.push(ring.map(([lon, lat]) => frame.toXY(lon, lat)));
  }
  return out;
}

/** The coastlines as one SVG path (fill it with the even-odd rule, so lakes stay open). */
export function landPath(rings: LandRings, frame: MapFrame): string {
  let d = '';
  for (const ring of projected(rings, frame)) {
    ring.forEach((p, i) => { d += `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`; });
    d += 'Z';
  }
  return d;
}

/**
 * The land as a field of dots, `pitch` pixels apart: the centre of every cell
 * of the frame that lies on land. Worked out a row at a time, from where the
 * row crosses the coastlines.
 */
export function landDots(rings: LandRings, frame: MapFrame, pitch: number): Array<{ x: number; y: number }> {
  const dots: Array<{ x: number; y: number }> = [];
  if (!(pitch > 0) || frame.width <= 0 || frame.height <= 0) return dots;
  const shapes = projected(rings, frame);
  const columns = Math.floor(frame.width / pitch), rows = Math.floor(frame.height / pitch);
  const left = frame.x + (frame.width - columns * pitch) / 2 + pitch / 2, top = frame.y + (frame.height - rows * pitch) / 2 + pitch / 2;
  for (let row = 0; row < rows; row += 1) {
    const y = top + row * pitch;
    const crossings: number[] = [];
    for (const ring of shapes) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
        const a = ring[j], b = ring[i];
        if ((a.y <= y) !== (b.y <= y)) crossings.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
    }
    crossings.sort((p, q) => p - q);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const from = Math.max(0, Math.ceil((crossings[k] - left) / pitch)), to = Math.min(columns - 1, Math.floor((crossings[k + 1] - left) / pitch));
      for (let column = from; column <= to; column += 1) dots.push({ x: left + column * pitch, y });
    }
  }
  return dots;
}

// ---------------------------------------------------------------- places

export interface PlacedGroup {
  id: string;
  name: string;
  lat: number;
  lon: number;
  tiles: StatusTile[];
}

const numberOf = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
const onEarth = (lat: number, lon: number) => isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

/** Where Home Assistant says home is. */
export function homeOf(entities: Record<string, StatusEntity>): { lat: number; lon: number } | null {
  const attrs = entities['zone.home']?.attributes;
  const lat = numberOf(attrs?.latitude), lon = numberOf(attrs?.longitude);
  return onEarth(lat, lon) ? { lat, lon } : null;
}

export interface PlaceOptions {
  /** Where tiles that fit no place go. */
  home?: { lat: number; lon: number } | null;
  homeName?: string;
  /** 'home' puts the rest at home; 'hide' leaves them off the map. */
  rest?: 'home' | 'hide';
}

/**
 * Each tile's place: the first of the user's places that claims it (by entity,
 * then by name), else the tile's own position when it has one, else home.
 * Places come back in the order given, then the self-placed, then home; a
 * place nothing belongs to is still listed, empty.
 */
export function placeTiles(tiles: StatusTile[], entities: Record<string, StatusEntity>, places: StatusPlace[], options: PlaceOptions = {}): { groups: PlacedGroup[]; unplaced: StatusTile[] } {
  const valid = places.filter(p => p && onEarth(numberOf(p.lat), numberOf(p.lon)));
  const groups: PlacedGroup[] = valid.map(p => ({ id: p.id, name: p.name || 'Place', lat: numberOf(p.lat), lon: numberOf(p.lon), tiles: [] }));
  const tests = valid.map(p => matcher(p.match));
  const picked = valid.map(p => new Set(p.entities || []));
  const self: PlacedGroup[] = [];
  const home: PlacedGroup | null = options.home && (options.rest || 'home') === 'home' ? { id: 'home', name: options.homeName || 'Home', lat: options.home.lat, lon: options.home.lon, tiles: [] } : null;
  const unplaced: StatusTile[] = [];
  for (const tile of tiles) {
    let at = picked.findIndex(set => set.has(tile.entityId));
    if (at < 0) at = tests.findIndex(test => !!test && (test(tile.name) || test(tile.entityId)));
    if (at >= 0) { groups[at].tiles.push(tile); continue; }
    const attrs = entities[tile.entityId]?.attributes;
    const lat = numberOf(attrs?.latitude), lon = numberOf(attrs?.longitude);
    if (onEarth(lat, lon)) { self.push({ id: `at:${tile.entityId}`, name: tile.name, lat, lon, tiles: [tile] }); continue; }
    if (home) home.tiles.push(tile); else unplaced.push(tile);
  }
  return { groups: [...groups, ...self, ...(home && home.tiles.length ? [home] : [])], unplaced };
}

// --------------------------------------------------------------- markers

export interface MapMarker {
  /** The ids of the places it stands for. */
  ids: string[];
  name: string;
  x: number;
  y: number;
  r: number;
  tiles: StatusTile[];
}

/** How big a marker is for a number of tiles: grows with the square root, so area tracks the count. */
export function markerRadius(count: number, unit: number): number {
  return unit * (count <= 1 ? 1 : 1 + Math.min(2.4, Math.sqrt(count - 1) * 0.5));
}

/**
 * One marker per place, merging the ones that would overlap: the busiest
 * places are set down first and a later one within reach joins it. A merged
 * marker sits at the centre of its places, weighted by how much is at each.
 */
export function clusterPlaces(groups: PlacedGroup[], frame: MapFrame, unit: number): MapMarker[] {
  const order = groups.map((g, index) => ({ g, index })).sort((a, b) => b.g.tiles.length - a.g.tiles.length || a.index - b.index);
  const markers: Array<MapMarker & { weight: number }> = [];
  for (const { g } of order) {
    const p = frame.toXY(g.lon, g.lat);
    const r = markerRadius(g.tiles.length, unit);
    const near = markers.find(m => Math.hypot(m.x - p.x, m.y - p.y) < (m.r + r) * 0.85);
    if (!near) { markers.push({ ids: [g.id], name: g.name, x: p.x, y: p.y, r, tiles: [...g.tiles], weight: Math.max(1, g.tiles.length) }); continue; }
    const weight = Math.max(1, g.tiles.length);
    near.x = (near.x * near.weight + p.x * weight) / (near.weight + weight);
    near.y = (near.y * near.weight + p.y * weight) / (near.weight + weight);
    near.weight += weight;
    near.ids.push(g.id);
    near.tiles.push(...g.tiles);
    near.r = markerRadius(near.tiles.length, unit);
    near.name = `${near.ids.length} places`;
  }
  return markers.map(({ weight: _weight, ...marker }) => marker);
}

// ---------------------------------------------------------------- cities

/** Cities to pick a place from: name, latitude, longitude. Enough for a dot on a world map; not for navigation. */
export const CITIES: Array<[string, number, number]> = [
  ['Abu Dhabi', 24.5, 54.4], ['Amsterdam', 52.4, 4.9], ['Anchorage', 61.2, -149.9], ['Ashburn', 39.0, -77.5], ['Athens', 38.0, 23.7], ['Atlanta', 33.7, -84.4], ['Auckland', -36.85, 174.8],
  ['Bangkok', 13.75, 100.5], ['Barcelona', 41.4, 2.2], ['Beijing', 39.9, 116.4], ['Bengaluru', 13.0, 77.6], ['Berlin', 52.5, 13.4], ['Bogotá', 4.7, -74.1], ['Boston', 42.4, -71.1],
  ['Brisbane', -27.5, 153.0], ['Brussels', 50.85, 4.35], ['Bucharest', 44.4, 26.1], ['Budapest', 47.5, 19.0], ['Buenos Aires', -34.6, -58.4],
  ['Cairo', 30.0, 31.2], ['Calgary', 51.0, -114.1], ['Cape Town', -33.9, 18.4], ['Casablanca', 33.6, -7.6], ['Chennai', 13.1, 80.3], ['Chicago', 41.9, -87.6], ['Columbus', 40.0, -83.0], ['Copenhagen', 55.7, 12.6],
  ['Dallas', 32.8, -96.8], ['Delhi', 28.6, 77.2], ['Denver', 39.7, -105.0], ['Dhaka', 23.8, 90.4], ['Doha', 25.3, 51.5], ['Dubai', 25.2, 55.3], ['Dublin', 53.3, -6.3],
  ['Edinburgh', 55.95, -3.2], ['Frankfurt', 50.1, 8.7], ['Geneva', 46.2, 6.1], ['Hamburg', 53.55, 10.0], ['Hanoi', 21.0, 105.85], ['Helsinki', 60.2, 24.9], ['Ho Chi Minh City', 10.8, 106.7],
  ['Hong Kong', 22.3, 114.2], ['Honolulu', 21.3, -157.9], ['Houston', 29.8, -95.4], ['Hyderabad', 17.4, 78.5], ['Istanbul', 41.0, 29.0],
  ['Jakarta', -6.2, 106.8], ['Johannesburg', -26.2, 28.0], ['Kansas City', 39.1, -94.6], ['Karachi', 24.9, 67.0], ['Kuala Lumpur', 3.1, 101.7], ['Kyiv', 50.45, 30.5],
  ['Lagos', 6.5, 3.4], ['Las Vegas', 36.2, -115.1], ['Lima', -12.0, -77.0], ['Lisbon', 38.7, -9.1], ['London', 51.5, -0.1], ['Los Angeles', 34.1, -118.2],
  ['Madrid', 40.4, -3.7], ['Manama', 26.2, 50.6], ['Manchester', 53.5, -2.2], ['Manila', 14.6, 121.0], ['Marseille', 43.3, 5.4], ['Melbourne', -37.8, 145.0], ['Mexico City', 19.4, -99.1],
  ['Miami', 25.8, -80.2], ['Milan', 45.5, 9.2], ['Minneapolis', 45.0, -93.3], ['Montreal', 45.5, -73.6], ['Moscow', 55.75, 37.6], ['Mumbai', 19.1, 72.9], ['Munich', 48.1, 11.6],
  ['Nairobi', -1.3, 36.8], ['New York', 40.7, -74.0], ['Osaka', 34.7, 135.5], ['Oslo', 59.9, 10.75], ['Paris', 48.9, 2.35], ['Perth', -31.95, 115.9], ['Phoenix', 33.4, -112.1],
  ['Portland', 45.5, -122.7], ['Prague', 50.1, 14.4], ['Reykjavik', 64.1, -21.9], ['Rio de Janeiro', -22.9, -43.2], ['Riyadh', 24.7, 46.7], ['Rome', 41.9, 12.5],
  ['Salt Lake City', 40.8, -111.9], ['San Francisco', 37.8, -122.4], ['San Jose', 37.3, -121.9], ['Santiago', -33.4, -70.7], ['São Paulo', -23.6, -46.6], ['Seattle', 47.6, -122.3],
  ['Seoul', 37.6, 127.0], ['Shanghai', 31.2, 121.5], ['Shenzhen', 22.5, 114.1], ['Singapore', 1.35, 103.8], ['Sofia', 42.7, 23.3], ['Stockholm', 59.3, 18.1], ['Sydney', -33.9, 151.2],
  ['Taipei', 25.0, 121.5], ['Tel Aviv', 32.1, 34.8], ['Tokyo', 35.7, 139.7], ['Toronto', 43.7, -79.4], ['Vancouver', 49.3, -123.1], ['Vienna', 48.2, 16.4],
  ['Warsaw', 52.2, 21.0], ['Washington', 38.9, -77.0], ['Wellington', -41.3, 174.8], ['Zurich', 47.4, 8.5],
];

/** The city a spot is, when it is one from the list. */
export function cityAt(lat: number, lon: number): string {
  const hit = CITIES.find(([, cityLat, cityLon]) => Math.abs(cityLat - lat) < 0.01 && Math.abs(cityLon - lon) < 0.01);
  return hit ? hit[0] : '';
}
