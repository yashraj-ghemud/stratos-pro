// Downloads CC0 textures from Poly Haven (https://polyhaven.com, CC0 licence) into public/tex
import fs from 'node:fs';
const want = {
  grass: 'aerial_grass_rock', rock: 'aerial_rocks_04', snow: 'snow_field_aerial', sand: 'aerial_beach_01',
  dirt: 'aerial_mud_1', forest: 'forrest_ground_01', asphalt: 'asphalt_02', concrete: 'concrete_floor_worn_001',
  metal: 'metal_plate', roof: 'roof_tiles_14', wall: 'concrete_wall_008'
};
const maps = { diff: ['Diffuse', '2k'], nor: ['nor_gl', '2k'], rough: ['Rough', '1k'] };
for (const [name, id] of Object.entries(want)) {
  const files = await (await fetch('https://api.polyhaven.com/files/' + id)).json();
  for (const [suffix, [key, res]] of Object.entries(maps)) {
    const entry = files[key] && files[key][res] && files[key][res].jpg;
    if (!entry) { console.log('missing', id, key); continue; }
    const out = `public/tex/${name}_${suffix}.jpg`;
    if (fs.existsSync(out)) continue;
    const buf = Buffer.from(await (await fetch(entry.url)).arrayBuffer());
    fs.writeFileSync(out, buf);
    console.log(out, (buf.length / 1e6).toFixed(1) + 'MB');
  }
}
const wn = await fetch('https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/textures/waternormals.jpg');
fs.writeFileSync('public/tex/waternormals.jpg', Buffer.from(await wn.arrayBuffer()));
console.log('waternormals', wn.status);
