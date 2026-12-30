/**
 * Private files: driver verification documents. Never public, never shown to other users; only staff
 * review them (admin, milestone M6). Paths are server-made (`verification/<userId>/<uploadId>`).
 *
 * - `memory`: tests;
 * - `fs:<directory>`: local development and self-hosting (Iraqi hosting option, docs/BACKEND_PLAN.md §11).
 * On Supabase a private Storage bucket takes this role (added with the deployment, milestone M8).
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

export interface StoredDocument {
  bytes: Uint8Array;
  contentType: string;
}

export interface DocumentStore {
  put(path: string, doc: StoredDocument): Promise<void>;
  get(path: string): Promise<StoredDocument | null>;
  delete(path: string): Promise<void>;
}

const SAFE_PATH = /^[a-z0-9-]+(\/[a-z0-9-]+)*$/;

function checkPath(path: string): string {
  if (!SAFE_PATH.test(path) || path.length > 200) throw new Error('Invalid document path');
  return path;
}

export function memoryDocumentStore(): DocumentStore & { readonly size: number } {
  const docs = new Map<string, StoredDocument>();
  return {
    get size() {
      return docs.size;
    },
    async put(path, doc) {
      docs.set(checkPath(path), { bytes: new Uint8Array(doc.bytes), contentType: doc.contentType });
    },
    async get(path) {
      return docs.get(checkPath(path)) ?? null;
    },
    async delete(path) {
      docs.delete(checkPath(path));
    },
  };
}

export function fsDocumentStore(directory: string): DocumentStore {
  const root = resolve(directory);
  const fileOf = (path: string) => join(root, `${checkPath(path)}.bin`);
  const typeOf = (path: string) => join(root, `${checkPath(path)}.type`);
  return {
    async put(path, doc) {
      await mkdir(dirname(fileOf(path)), { recursive: true, mode: 0o700 });
      await writeFile(fileOf(path), doc.bytes, { mode: 0o600 });
      await writeFile(typeOf(path), doc.contentType, { mode: 0o600 });
    },
    async get(path) {
      try {
        const [bytes, contentType] = await Promise.all([readFile(fileOf(path)), readFile(typeOf(path), 'utf8')]);
        return { bytes: new Uint8Array(bytes), contentType };
      } catch {
        return null;
      }
    },
    async delete(path) {
      await rm(fileOf(path), { force: true });
      await rm(typeOf(path), { force: true });
    },
  };
}

export function createDocumentStore(spec: string): DocumentStore {
  if (spec === 'memory') return memoryDocumentStore();
  if (spec.startsWith('fs:') && spec.length > 3) return fsDocumentStore(spec.slice(3));
  throw new Error(`Unknown DOCUMENT_STORE "${spec}"`);
}
