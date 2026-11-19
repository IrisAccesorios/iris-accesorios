export interface MediaStoragePort {
  /**
   * Carga un buffer de archivo en el medio de almacenamiento especificado.
   * @param fileBuffer Buffer en memoria del archivo
   * @param key Clave única/ruta de almacenamiento (storageKey)
   * @param mimeType Tipo MIME del contenido
   * @returns Objeto con la URL pública resoluble del recurso
   */
  upload(
    fileBuffer: Buffer,
    key: string,
    mimeType: string,
  ): Promise<{ publicUrl: string }>;

  /**
   * Elimina un recurso físico asociado a la clave dada.
   * @param key Clave única/ruta de almacenamiento (storageKey)
   */
  delete(key: string): Promise<void>;

  /**
   * Verifica la existencia física del asset en el almacenamiento.
   * @param key Clave única/ruta de almacenamiento (storageKey)
   */
  exists(key: string): Promise<boolean>;
}
