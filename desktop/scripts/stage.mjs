import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(desktop, '..');
const app = path.join(desktop, 'app');

function packageDirectory(name) {
  for (let directory = desktop; ; directory = path.dirname(directory)) {
    const candidate = path.join(directory, 'node_modules', ...name.split('/'));
    if (existsSync(path.join(candidate, 'package.json'))) return candidate;
    if (path.dirname(directory) === directory) throw new Error(`Cannot find ${name}; run npm install first`);
  }
}

const manifest = JSON.parse(await readFile(path.join(desktop, 'package.json'), 'utf8'));
const runtimePackages = ['@electric-sql/pglite', '@electric-sql/pglite-postgis'];

await rm(path.join(app, 'resources'), { recursive: true, force: true });
await rm(path.join(app, 'node_modules'), { recursive: true, force: true });
await mkdir(path.join(app, 'resources'), { recursive: true });

await cp(path.join(root, 'client', 'dist'), path.join(app, 'resources', 'renderer'), { recursive: true });
await cp(path.join(root, 'server', 'migrations'), path.join(app, 'resources', 'migrations'), { recursive: true });

const snapshot = path.join(desktop, 'snapshot', 'archive.tar.gz');
if (existsSync(snapshot)) {
  await mkdir(path.join(app, 'resources', 'snapshot'), { recursive: true });
  await cp(snapshot, path.join(app, 'resources', 'snapshot', 'archive.tar.gz'));
  console.log('bundled archive snapshot');
} else {
  console.warn('no archive snapshot found; the app will build its archive on first launch (run "npm run snapshot")');
}

const dependencies = {};
for (const name of runtimePackages) {
  const source = packageDirectory(name);
  const packageJson = path.join(source, 'package.json');
  const { version } = JSON.parse(await readFile(packageJson, 'utf8'));
  dependencies[name] = version;
  await cp(source, path.join(app, 'node_modules', ...name.split('/')), {
    recursive: true,
    filter: (file) => !/\.map$|[\\/]src[\\/]/.test(file),
  });
}

await writeFile(
  path.join(app, 'package.json'),
  `${JSON.stringify(
    {
      name: 'mayday',
      productName: manifest.productName,
      version: manifest.version,
      description: manifest.description,
      author: manifest.author,
      license: manifest.license,
      main: 'dist/main.cjs',
      dependencies,
    },
    null,
    2,
  )}\n`,
);

console.log(`staged desktop app ${manifest.version} in ${path.relative(root, app)}`);
