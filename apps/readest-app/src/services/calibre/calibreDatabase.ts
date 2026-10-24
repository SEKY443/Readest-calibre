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

/**
 * Every book of a Calibre library. metadata.db is cached on the device and
 * downloaded again only when the library's database changed.
 */
export const loadCalibreLibrary = async ({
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
