import type { Book } from '@/types/book';
import type { AppService } from '@/types/system';
import type { CalibreSettings } from '@/types/settings';
import type { ProgressHandler } from '@/utils/transfer';
import { buildCalibreSource } from './buildCalibreSource';
import { importCalibreBook } from './importCalibreBook';
import type { CalibreSource } from './calibreSource';

interface DownloadParams {
  appService: AppService;
  calibre: CalibreSettings | undefined;
  stub: Book;
  library: Book[];
  getLibrary?: () => Book[];
  onLibraryChange?: (library: Book[]) => void;
  onProgress?: ProgressHandler;
  /** Overridable for tests. */
  buildSource?: (calibre: CalibreSettings, appService: AppService) => Promise<CalibreSource | null>;
}

/** Download a Calibre stub's file and turn it into a normal, downloaded book. */
export const downloadCalibreStub = async ({
  appService,
  calibre,
  stub,
  library,
  getLibrary,
  onLibraryChange,
  onProgress,
  buildSource = buildCalibreSource,
}: DownloadParams): Promise<Book> => {
  const ref = stub.calibre;
  if (!ref) throw new Error('Not a Calibre book');
  const source = calibre ? await buildSource(calibre, appService) : null;
  if (!source) throw new Error('Calibre library is not available. Check the connection.');

  const wanted = `${ref.fileName}.${ref.format}`.toLowerCase();
  const files = await source.listBookFiles(ref.path);
  const file = files.find((f) => f.name.toLowerCase() === wanted);
  if (!file) throw new Error(`File not found in Calibre: ${ref.fileName}.${ref.format}`);

  return importCalibreBook({
    appService,
    source,
    stub,
    ref: file.ref,
    library,
    getLibrary,
    onLibraryChange,
    onProgress,
  });
};
