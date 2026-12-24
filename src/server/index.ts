import { createKrikbuzzServer } from './app.js';
import { loadConfig } from './config.js';

async function main() {
  const config = loadConfig();
  const instance = await createKrikbuzzServer(config);
  await instance.start();

  const shutdown = async (signal: string) => {
    console.log(`\n[krikbuzz] Received ${signal}, shutting down gracefully...`);
    await instance.stop();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[krikbuzz] Fatal startup error:', err);
  process.exit(1);
});
