import 'reflect-metadata';
import * as dotenv from 'dotenv';
import dataSource from '../src/database/data-source';
import { seedInitialContent } from '../src/module/seeders/04-content.seed';

dotenv.config();

async function main(): Promise<void> {
  await dataSource.initialize();
  try {
    await seedInitialContent(dataSource);
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  console.error('❌ No se pudo inicializar el contenido del CMS:', error);
  process.exitCode = 1;
});
