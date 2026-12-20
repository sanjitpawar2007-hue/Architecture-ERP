/**
 * Small helpers shared by the server maintenance scripts.
 */

export function parseCliArgs(argv) {
  const args = {};
  for (const raw of argv) {
    if (!raw.startsWith('--')) continue;
    const eq = raw.indexOf('=');
    const rawKey = eq === -1 ? raw.slice(2) : raw.slice(2, eq);
    const key = rawKey.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    args[key] = eq === -1 ? true : raw.slice(eq + 1);
  }
  return args;
}

/**
 * Returns every object key under a storage prefix, walking nested folders.
 */
export async function listStorageObjects(supabase, bucket, prefix = '') {
  const keys = [];

  async function walk(dir) {
    let offset = 0;
    const limit = 1000;
    for (;;) {
      const { data, error } = await supabase.storage
        .from(bucket)
        .list(dir, { limit, offset });
      if (error) throw new Error(`Storage list failed at "${dir || '/'}": ${error.message}`);
      const entries = data || [];
      for (const entry of entries) {
        const fullPath = dir ? `${dir}/${entry.name}` : entry.name;
        if (entry.id === null) {
          await walk(fullPath);
        } else {
          keys.push(fullPath);
        }
      }
      if (entries.length < limit) break;
      offset += limit;
    }
  }

  await walk(prefix);
  return keys;
}
