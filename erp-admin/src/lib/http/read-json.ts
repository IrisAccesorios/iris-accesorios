/** Reads JSON when possible; empty or invalid bodies resolve to null. */
export async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}
