/**
 * Migra opcionalmente archivos históricos desde ./uploads a Neon Storage.
 * No modifica PostgreSQL ni elimina archivos locales; preserva la estructura de claves.
 *
 * pnpm exec ts-node -r tsconfig-paths/register scripts/migrate-local-uploads-to-neon.ts --dry-run
 * pnpm exec ts-node -r tsconfig-paths/register scripts/migrate-local-uploads-to-neon.ts --apply
 */
import 'dotenv/config';
import { promises as fs } from 'node:fs';
import { join, relative, sep, extname } from 'node:path';
import { S3Client, PutObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';

const root = join(process.cwd(), 'uploads');
const apply = process.argv.includes('--apply');
const endpoint = process.env.AWS_ENDPOINT_URL_S3;
const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
const bucket = process.env.AWS_S3_BUCKET || 'assets';

if (!endpoint || !accessKeyId || !secretAccessKey) {
  throw new Error('Configura las variables AWS_* de Neon en el archivo .env antes de ejecutar.');
}
if (apply && process.argv.includes('--dry-run')) throw new Error('Usa solo --apply o --dry-run');

const s3 = new S3Client({
  endpoint,
  region: process.env.AWS_REGION || 'us-east-1',
  forcePathStyle: true,
  credentials: { accessKeyId, secretAccessKey },
});

async function* files(dir: string): AsyncGenerator<string> {
  for (const item of await fs.readdir(dir, { withFileTypes: true })) {
    if (item.isDirectory()) yield* files(join(dir, item.name));
    else if (item.isFile()) yield join(dir, item.name);
  }
}

const types: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.gif': 'image/gif',
  '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.webm': 'video/webm',
};

async function main() {
  try { await fs.access(root); }
  catch { console.log('No existe la carpeta local uploads; nada que migrar.'); return; }
  let found = 0, uploaded = 0, skipped = 0, failed = 0;
  for await (const file of files(root)) {
    const key = relative(root, file).split(sep).join('/');
    if (!/^(products|invoices|content)\//.test(key)) {
      console.log(`OMITIDO fuera de prefijos admitidos: ${key}`);
      skipped++; continue;
    }
    found++;
    if (!apply) { console.log(`PREVISUALIZAR: ${key}`); continue; }
    try {
      try {
        await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        console.log(`YA EXISTE: ${key}`); skipped++; continue;
      } catch (error) {
        const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
        if (status !== 404) throw error;
      }
      const data = await fs.readFile(file);
      await s3.send(new PutObjectCommand({
        Bucket: bucket, Key: key, Body: data,
        ContentType: types[extname(file).toLowerCase()] || 'application/octet-stream',
        ContentDisposition: 'inline',
      }));
      uploaded++;
      console.log(`SUBIDO: ${key}`);
    } catch (error) {
      failed++; console.error(`ERROR: ${key}`, (error as Error).message);
    }
  }
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', found, uploaded, skipped, failed }, null, 2));
  if (failed) process.exitCode = 1;
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
