export interface UploadOptions {
  /**
   * Lista blanca de tipos MIME permitidos. Si no se especifica, se aceptan tipos seguros estándar.
   */
  allowedMimeTypes?: string[];

  /**
   * Tamaño máximo permitido en bytes (por defecto 10MB).
   */
  maxSizeBytes?: number;

  /**
   * Prefijo/carpeta lógica para la storageKey (ej. 'content/assets', 'content/heroes').
   */
  prefix?: string;

  /**
   * Si es true, exige que el archivo sea una imagen con dimensiones válidas reconocibles.
   */
  enforceDimensions?: boolean;
}

export interface ProcessedMediaFile {
  storageKey: string;
  originalName: string;
  mimeType: string;
  extension: string;
  sizeBytes: number;
  checksumSha256: string;
  widthPx: number | null;
  heightPx: number | null;
  buffer: Buffer;
}
