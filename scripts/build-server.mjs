import { build } from 'esbuild';
import { SERVER_MINIFY } from './serverMinify.mjs';
import { writeFingerprints } from './maintenanceFingerprint.mjs';
import { assertReleaseFits } from './releaseSize.mjs';

const release = process.env.VITE_OPENQAREER_RELEASE || 'local';

const shared = {
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  sourcemap: false,
  ...SERVER_MINIFY,
  legalComments: 'none',
  define: {
    __OPENQAREER_RELEASE__: JSON.stringify(release),
  },
  banner: {
    js: [
      "import { createRequire as __createRequire } from 'node:module';",
      'const require = __createRequire(import.meta.url);',
    ].join('\n'),
  },
  external: ['playwright', 'playwright-core', 'fsevents', 'chromium-bidi'],
};

// HTTP, pool maintenance and isolated bounded fit worker share one release artifact.
// Worker activation is a separate release operation.
// B759: the web build's metafile lists its schema sources for the maintenance fingerprint.
const web = await build({
  ...shared,
  entryPoints: ['server/index.ts'],
  outfile: 'dist/server.mjs',
  metafile: true,
});
await build({ ...shared, entryPoints: ['server/maintenance.ts'], outfile: 'dist/maintenance.mjs' });
// B643: site render runs on its own event loop; maintenance.mjs spawns it from the same directory.
// Прод 10.12: чтения веб-таймеров лендинга и карт сайта — в своём потоке, рядом с server.mjs.
await build({
  ...shared,
  entryPoints: ['server/webRefresh/refreshWorker.ts'],
  outfile: 'dist/web-refresh-worker.mjs',
});
await build({
  ...shared,
  entryPoints: ['server/vacancies/siteRenderWorker.ts'],
  outfile: 'dist/site-render-worker.mjs',
});
// B756: hh.ru fetch (request and body) on its own event loop; maintenance.mjs spawns it.
await build({
  ...shared,
  entryPoints: ['server/vacancies/hhFetchWorker.ts'],
  outfile: 'dist/hh-fetch-worker.mjs',
});
// B645: freehire pages pass, as a thread of the maintenance process and as its own unit
// (deploy/bootstrap-freehire-pages.sh). Their shared chunks are part of the fingerprint.
await build({
  ...shared,
  entryPoints: {
    'freehire-pages-worker': 'server/companyDirectory/freehire/freehirePagesWorker.ts',
    'freehire-pages-run': 'server/companyDirectory/freehire/freehirePagesRun.ts',
  },
  splitting: true,
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
  chunkNames: 'chunks/freehire-pages/[name]-[hash]',
});
// B649-3: heavy maintenance reads (landing, salary snapshots, sitemaps) in their own thread.
await build({
  ...shared,
  entryPoints: ['server/maintenance/heavyReads/heavyReadWorker.ts'],
  outfile: 'dist/heavy-read-worker.mjs',
});
await build({
  ...shared,
  entryPoints: ['scripts/run-vacancy-mechanics-worker.ts'],
  outfile: 'dist/vacancy-mechanics-worker.mjs',
});

// B567: the resume export embeds these fonts (Cyrillic and ₽); the bundle cannot carry binaries.
const { copyFile, mkdir } = await import('node:fs/promises');
const RESUME_FONTS = [
  'DejaVuSerif.ttf',
  'DejaVuSerif-Bold.ttf',
  'DejaVuSerif-Italic.ttf',
  'DejaVuSans.ttf',
  'DejaVuSans-Bold.ttf',
  'DejaVuSans-Oblique.ttf',
];
await mkdir('dist/fonts/resume', { recursive: true });
for (const font of RESUME_FONTS) {
  await copyFile(`node_modules/dejavu-fonts-ttf/ttf/${font}`, `dist/fonts/resume/${font}`);
}

// B644: freehire repo board catalog, read by the maintenance step at runtime.
await mkdir('dist/data/freehire', { recursive: true });
await copyFile(
  'server/companyDirectory/freehire/data/freehire-boards-2026-09-03.tsv.gz',
  'dist/data/freehire/freehire-boards-2026-09-03.tsv.gz',
);

// B645: employer board pointers from Career Ops (CC BY 4.0, see NOTICE).
await mkdir('dist/data/careerOps', { recursive: true });
for (const name of ['employer-boards.ndjson', 'LICENSE', 'CONTRIBUTIONS.md']) {
  await copyFile(`server/companyDirectory/careerOps/data/${name}`, `dist/data/careerOps/${name}`);
}

// Tools run on a host by hand: B645 multi-host shards, B817 name clean-up, B803 salary slices.
// They share one set of chunks: as separate bundles they pushed the release past the
// host's unpacked limit (08.12). A tool copied to another host needs `chunks/` with it.
await build({
  ...shared,
  entryPoints: {
    'freehire-pages-shard-run': 'server/companyDirectory/freehire/freehirePagesShardRun.ts',
    'freehire-pages-shard-import': 'server/companyDirectory/freehire/freehirePagesShardImport.ts',
    'freehire-pages-worklist-export':
      'server/companyDirectory/freehire/freehirePagesWorklistExport.ts',
    'company-cleanup': 'server/companyDirectory/curation/cleanupCli.ts',
    'salary-import': 'server/vacancies/salaryBenchmarks/salaryImportRun.ts',
  },
  splitting: true,
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
  chunkNames: 'chunks/[name]-[hash]',
});

// B759: deploy restarts maintenance and the mechanics worker only when these change.
writeFingerprints('dist', release, web.metafile);

// Last step: everything the release archive takes from dist is in place.
assertReleaseFits('dist');
