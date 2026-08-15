import fs from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
for (const directory of ['cache', 'output', 'temp']) {
  const target = path.join(root, directory);
  await fs.rm(target, {recursive: true, force: true});
  await fs.mkdir(target, {recursive: true});
  console.log(`Cleaned ${directory}${path.sep}`);
}
