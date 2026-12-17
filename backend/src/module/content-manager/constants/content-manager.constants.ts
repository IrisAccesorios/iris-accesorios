export const MEDIA_STORAGE_PORT = Symbol('MEDIA_STORAGE_PORT');

export const CONTENT_READ = 'CONTENT_READ';
export const CONTENT_WRITE = 'CONTENT_WRITE';
export const CONTENT_DELETE = 'CONTENT_DELETE';
export const CONTENT_PUBLISH = 'CONTENT_PUBLISH';

export enum ContentPermission {
  READ = 'CONTENT_READ',
  WRITE = 'CONTENT_WRITE',
  DELETE = 'CONTENT_DELETE',
  PUBLISH = 'CONTENT_PUBLISH',
}

export const LOGO_ALLOWED_MIME_TYPES = ['image/png', 'image/svg+xml'] as const;
export const LOGO_MAX_SIZE_BYTES = 1024 * 1024;
export const LOGO_STORAGE_PREFIX = 'content/logo';
export const LOGO_SINGLETON_KEY = 1;
export const LOGO_PLACEMENTS = ['erp', 'store_header', 'store_footer'] as const;
export type LogoPlacement = (typeof LOGO_PLACEMENTS)[number];

export const CONTENT_SERVICE_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
] as const;
export const CONTENT_SERVICE_MAX_SIZE_BYTES = 2 * 1024 * 1024;
export const CONTENT_SERVICE_REFERENCE_WIDTH = 600;
export const CONTENT_SERVICE_REFERENCE_HEIGHT = 800;
export const CONTENT_SERVICE_STORAGE_PREFIX = 'content/services';
export const CONTENT_SERVICE_MIN_POSITION = 1;
export const CONTENT_SERVICE_MAX_POSITION = 6;

export const ABOUT_US_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;
export const ABOUT_US_MAX_SIZE_BYTES = 5 * 1024 * 1024;
export const ABOUT_US_STORAGE_PREFIX = 'content/about-us';

export const SERVICE_ALLOWED_MIME_TYPES = CONTENT_SERVICE_ALLOWED_MIME_TYPES;
export const SERVICE_MAX_SIZE_BYTES = CONTENT_SERVICE_MAX_SIZE_BYTES;
export const SERVICE_REFERENCE_WIDTH = CONTENT_SERVICE_REFERENCE_WIDTH;
export const SERVICE_REFERENCE_HEIGHT = CONTENT_SERVICE_REFERENCE_HEIGHT;
export const SERVICE_MIN_POSITION = CONTENT_SERVICE_MIN_POSITION;
export const SERVICE_MAX_POSITION = CONTENT_SERVICE_MAX_POSITION;
