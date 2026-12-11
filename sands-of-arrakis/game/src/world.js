export const ASSETS = new URL("../../assets/", import.meta.url);
export const SIZE = 100;
const MARKERS = ["spice_vein", "thumper_pad", "player_spawn", "enemy_spawn"];
const colorKey = (r, g, b) => (r << 16) | (g << 8) | b;

export async function loadImage(path) {
  const image = new Image();
  image.src = new URL(path, ASSETS).href;
  await image.decode();
  return image;
}

export async function loadJSON(path) {
  const response = await fetch(new URL(path, ASSETS));
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

export function decodePlan(pixels, width, height, legend) {
  if (pixels.length !== width * height * 4) throw new Error("Invalid semantic map dimensions");
  const names = Object.keys(legend);
  const ids = Object.fromEntries(names.map((name, index) => [name, index]));
  if ([...MARKERS, "rock_outcrop", "monolith_wall", "walkable_sand", "deep_open_sand"]
    .some((name) => !Object.hasOwn(ids, name))) throw new Error("Incomplete surface legend");
  const byColor = new Map(names.map((name) => [colorKey(...legend[name]), ids[name]]));
  const plan = new Uint8Array(width * height);
  for (let i = 0; i < plan.length; i++) {
    const k = i * 4;
    const id = byColor.get(colorKey(pixels[k], pixels[k + 1], pixels[k + 2]));
    if (id === undefined || pixels[k + 3] !== 255) throw new Error("Unmapped semantic plan color");
    plan[i] = id;
  }

  const markers = Object.fromEntries(MARKERS.map((name) => [name, []]));
  const visited = new Uint8Array(plan.length);
  const markerIds = new Set(MARKERS.map((name) => ids[name]));
  for (let i = 0; i < plan.length; i++) {
    const id = plan[i];
    if (visited[i] || !markerIds.has(id)) continue;
    const queue = [i];
    visited[i] = 1;
    let sx = 0, sy = 0;
    for (let j = 0; j < queue.length; j++) {
      const p = queue[j], x = p % width, y = Math.floor(p / width);
      sx += x + .5;
      sy += y + .5;
      for (const next of [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p - width, p + width]) {
        if (plan[next] === id && !visited[next]) {
          visited[next] = 1;
          queue.push(next);
        }
      }
    }
    markers[names[id]].push({ x: SIZE * sx / (width * queue.length),
      y: SIZE * sy / (height * queue.length) });
  }
  if (MARKERS.some((name) => !markers[name].length)) throw new Error("Missing spawn or terrain markers");

  function surface(x, y) {
    if (!(x >= 0 && y >= 0 && x < SIZE && y < SIZE)) return "outside";
    return names[plan[Math.floor(y * height / SIZE) * width + Math.floor(x * width / SIZE)]];
  }

  function passable(x, y, radius = .7) {
    return [[0, 0], [-radius, 0], [radius, 0], [0, -radius], [0, radius]].every(([dx, dy]) => {
      const type = surface(x + dx, y + dy);
      return type !== "outside" && type !== "rock_outcrop" && type !== "monolith_wall";
    });
  }

  return { surface, passable, nodes: markers.spice_vein, pads: markers.thumper_pad,
    playerSpawn: markers.player_spawn[0], enemySpawns: markers.enemy_spawn };
}

export async function loadWorld() {
  const [plan, legend] = await Promise.all([loadImage("plan/map_plan.png"),
    loadJSON("plan/surface_legend.json")]);
  const canvas = document.createElement("canvas");
  canvas.width = plan.naturalWidth;
  canvas.height = plan.naturalHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(plan, 0, 0);
  return decodePlan(ctx.getImageData(0, 0, canvas.width, canvas.height).data,
    canvas.width, canvas.height, legend);
}
