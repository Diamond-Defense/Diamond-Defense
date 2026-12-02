import { rm, cp, mkdtemp, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { applyWranglerLogDefaults, PROJECT_WRANGLER_LOG_PATH, runNpm } from './lib/process.mjs';
import {
  PROJECT_ROOT,
  TEST_STATE,
  applyLocalMigrations,
  localDatabaseName,
  parsePort,
  readWranglerConfig,
  seedLocalDatabase,
  serveWorker,
} from './lib/workflow.mjs';

export async function main(argumentsList = process.argv.slice(2)) {
  // Retain runtime diagnostics when the worker exits during a test run.
  applyWranglerLogDefaults({ WRANGLER_LOG_PATH: PROJECT_WRANGLER_LOG_PATH });
  const port = parsePort(argumentsList, 4175);
  const config = await readWranglerConfig();
  const database = localDatabaseName(config);

  await rm(TEST_STATE, { recursive: true, force: true });
  console.log(`Creating isolated test D1 data in ${TEST_STATE}`);
  await applyLocalMigrations(database, TEST_STATE);
  await seedLocalDatabase(database, TEST_STATE);
  await runNpm(['run', 'build'], { cwd: PROJECT_ROOT });
  // Freeze build output: a developer rebuild must not replace assets mid-test.
  const snapshot = await mkdtemp(resolve(tmpdir(), 'diamond-builder-server-'));
  try {
    await cp(resolve(PROJECT_ROOT, '.svelte-kit'), resolve(snapshot, '.svelte-kit'), { recursive: true });
    await symlink(resolve(PROJECT_ROOT, 'node_modules'), resolve(snapshot, 'node_modules'), 'dir');
    const configPath = resolve(snapshot, 'wrangler.json');
    await writeFile(configPath, JSON.stringify({ ...config,
      main: resolve(snapshot, '.svelte-kit/cloudflare/_worker.js'),
      assets: { ...config.assets, directory: resolve(snapshot, '.svelte-kit/cloudflare') },
    }));
    await serveWorker({ port, statePath: TEST_STATE, configPath });
  } finally {
    await rm(snapshot, { recursive: true, force: true });
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : '';
if (import.meta.url === invokedPath) {
  main().catch((error) => {
    console.error(`Test server failed during setup or execution: ${error.message}`);
    process.exitCode = 1;
  });
}
