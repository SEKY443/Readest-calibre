import type { AppService } from '@/types/system';
import type { DatabaseService } from '@/types/database';
import { loadCalibreBooks, type CalibreBook } from './calibreLibrary';
import type { CalibreSource } from './calibreSource';

interface LoadParams {
  appService: AppService;
  source: CalibreSource;
  libraryKey: string;
  /** Overridable for tests. */
  openDb?: (path: string) => Promise<DatabaseService>;
  loadBooks?: (db: DatabaseService) => Promise<CalibreBook[]>;
}

const openNative = async (path: string): Promise<DatabaseService> => {
  const { NativeDatabaseService } = await import('@/services/database/nativeDatabaseService');
  return NativeDatabaseService.open(path);
};

// The cached database is one file per library, so two loads at once (the background sync
// and the Calibre page) would write it at the same time. Loads of a library share one.
const loading = new Map<string, Promise<CalibreBook[]>>();

/**
 * Every book of a Calibre library. metadata.db is cached on the device and
 * downloaded again only when the library's database changed.
 */
export const loadCalibreLibrary = (params: LoadParams): Promise<CalibreBook[]> => {
  const running = loading.get(params.libraryKey);
  if (running) return running;
  const load = loadOnce(params).finally(() => loading.delete(params.libraryKey));
  loading.set(params.libraryKey, load);
  return load;
};

const loadOnce = async ({
  appService,
  source,
  libraryKey,
  openDb = openNative,
  loadBooks = loadCalibreBooks,
}: LoadParams): Promise<CalibreBook[]> => {
  const dbPath = await appService.resolveFilePath(`calibre_${libraryKey}.db`, 'Cache');
  const stampName = `calibre_${libraryKey}.stamp`;
  const remoteStamp = await source.dbStamp();
  const cachedStamp = await appService
    .readFile(stampName, 'Cache', 'text')
    .then((text) => String(text))
    .catch(() => '');
  if (!(await appService.exists(dbPath, 'None')) || cachedStamp !== remoteStamp) {
    await source.downloadDb(dbPath);
    await appService.writeFile(stampName, 'Cache', remoteStamp);
  }

  const db = await openDb(`sqlite:${dbPath}`);
  try {
    return await loadBooks(db);
  } finally {
    await db.close();
  }
};
