import { readFileSync } from 'node:fs';

export function notices() {
  const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8').trim();
  const astro = read('node_modules/astronomy-engine/esm/astronomy.js');
  return [
    read('LICENSE'),
    'Three.js\n' + read('node_modules/three/LICENSE'),
    astro.slice(astro.indexOf('Astronomy library'), astro.indexOf('*/')).replace(/^    /gm, ''),
    read('THIRD-PARTY.md')
  ].join('\n\n') + '\n';
}
