import type { Request, Response, NextFunction } from 'express';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Logger } from '@nestjs/common';
import { NeonStorageService } from './neon-storage.service';

/**
 * Mantiene las URLs históricas /uploads/... pero descarga los bytes desde Neon.
 * El bucket puede ser PRIVADO: no se guardan URLs firmadas caducables en PostgreSQL.
 * Admite GET, HEAD y Range (lectura parcial para visores PDF/video).
 */
export function createNeonUploadsMiddleware(storage: NeonStorageService) {
  const logger = new Logger('NeonUploads');
  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();

    let key: string;
    try {
      const rawPath = decodeURIComponent(req.path.replace(/^\/+/, ''));
      if (/^private\//i.test(rawPath)) {
        res.status(403).send('Acceso denegado');
        return;
      }
      key = storage.normalizeKey(rawPath);
    } catch (err: any) {
      if (err?.status === 403 || err?.getStatus?.() === 403) {
        res.status(403).send('Acceso denegado');
        return;
      }
      res.status(400).send('Ruta de archivo no válida');
      return;
    }

    // No se reenvían cabeceras arbitrarias del cliente al almacenamiento.
    const rawRange = req.header('range');
    if (rawRange && !/^bytes=\d*-\d*$/.test(rawRange)) {
      res.status(416).send('Rango inválido');
      return;
    }

    try {
      const object =
        req.method === 'HEAD'
          ? await storage.headObject(key)
          : await storage.getObject(key, rawRange);

      if (object.ContentType) res.setHeader('Content-Type', object.ContentType);
      if (object.ContentLength != null)
        res.setHeader('Content-Length', object.ContentLength);
      if (object.ETag) res.setHeader('ETag', object.ETag);
      if (object.LastModified)
        res.setHeader('Last-Modified', object.LastModified.toUTCString());
      if (object.ContentDisposition)
        res.setHeader('Content-Disposition', object.ContentDisposition);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      if ('ContentRange' in object && object.ContentRange) {
        res.setHeader('Content-Range', object.ContentRange);
        res.status(206);
      }
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const body = 'Body' in object ? object.Body : undefined;
      if (!body) {
        res.status(502).end();
        return;
      }
      await pipeline(body as Readable, res);
    } catch (error) {
      if (storage.isNotFound(error)) {
        if (!res.headersSent) res.status(404).send('Archivo no encontrado');
        return;
      }
      // El rango solicitado puede quedar fuera del tamaño del objeto.
      if (
        (error as { $metadata?: { httpStatusCode?: number } })?.$metadata
          ?.httpStatusCode === 416
      ) {
        if (!res.headersSent) res.status(416).end();
        return;
      }
      // El navegador puede cancelar una descarga; no lo tratamos como caída del servicio.
      if (
        (error as NodeJS.ErrnoException)?.code === 'ERR_STREAM_PREMATURE_CLOSE'
      )
        return;
      logger.error(
        `Error leyendo ${key} desde Neon`,
        error instanceof Error ? error.stack : String(error),
      );
      if (!res.headersSent)
        res.status(502).send('No se pudo recuperar el archivo desde Neon');
      else res.destroy();
    }
  };
}
