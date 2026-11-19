const LOCAL_CMS_UPLOAD_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
  "[::1]",
]);

export function shouldDisableCmsImageOptimization(src: string): boolean {
  if (process.env.NODE_ENV === "production") {
    return false;
  }

  try {
    const url = new URL(src);

    return (
      url.protocol === "http:" &&
      LOCAL_CMS_UPLOAD_HOSTS.has(url.hostname) &&
      url.port === "3000" &&
      url.pathname.startsWith("/uploads/")
    );
  } catch {
    return false;
  }
}
