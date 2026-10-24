'use client';

import clsx from 'clsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { IoChevronBack } from 'react-icons/io5';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useKeyDownActions } from '@/hooks/useKeyDownActions';
import { useLibrary } from '@/hooks/useLibrary';
import { useTheme } from '@/hooks/useTheme';
import { useThemeStore } from '@/store/themeStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useLibraryStore } from '@/store/libraryStore';
import { Toast } from '@/components/Toast';
import { CachedImage } from '@/components/CachedImage';
import { getFileExtFromMimeType } from '@/libs/document';
import { ImportError } from '@/services/errors';
import { applyOPDSMetadata, getOPDSBookMetadata } from '@/services/opds/metadata';
import { buildCalibreSource } from '@/services/calibre/buildCalibreSource';
import type { CalibreSource } from '@/services/calibre/calibreSource';
import { calibreLibraryKey, isCalibreConfigured } from '@/services/calibre/calibreSettings';
import {
  calibreBookToPublication,
  loadCalibreBooks,
  type CalibreBook,
} from '@/services/calibre/calibreLibrary';
import { getHorizontalInsetStyle } from '@/utils/insets';
import { uniqueId } from '@/utils/misc';
import { md5 } from '@/utils/md5';
import CalibreForm from '@/components/settings/integrations/CalibreForm';
import { PublicationView } from '../opds/components/PublicationView';

const PAGE_SIZE = 60;
const COVER_PREFIX = 'calibre-cover:';
const FILE_PREFIX = 'calibre-file:';

type Status = 'loading' | 'ready' | 'error';

export default function CalibrePage() {
  const _ = useTranslation();
  const router = useRouter();
  const { appService } = useEnv();
  const { libraryLoaded } = useLibrary();
  const { safeAreaInsets, isIPhoneDuo } = useThemeStore();
  const { settings } = useSettingsStore();
  const calibre = settings.calibre;
  const configured = isCalibreConfigured(calibre);
  const libraryKey = calibre && configured ? calibreLibraryKey(calibre) : '';

  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState('');
  const [books, setBooks] = useState<CalibreBook[]>([]);
  const [query, setQuery] = useState('');
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<CalibreBook | null>(null);
  const [acquisitions, setAcquisitions] = useState<{ href: string; format: string }[]>([]);

  const sourceRef = useRef<CalibreSource | null>(null);
  const booksById = useRef(new Map<number, CalibreBook>());

  useTheme({ systemUIVisible: false });

  const goBack = useCallback(() => {
    if (selected) setSelected(null);
    else router.back();
  }, [selected, router]);
  useKeyDownActions({ onCancel: goBack });

  // Download metadata.db (only when the library has a newer copy) and read the books.
  useEffect(() => {
    if (!appService || !configured) return;
    let cancelled = false;
    (async () => {
      try {
        const source = await buildCalibreSource(calibre, appService);
        if (!source) throw new Error(_('Sign in again in Settings → Calibre.'));
        sourceRef.current = source;

        const dbPath = await appService.resolveFilePath(`calibre_${libraryKey}.db`, 'Cache');
        const remoteStamp = await source.dbStamp();
        const stampPath = `calibre_${libraryKey}.stamp`;
        const stamp = await appService
          .readFile(stampPath, 'Cache', 'text')
          .then((text) => String(text))
          .catch(() => '');
        if (!(await appService.exists(dbPath, 'None')) || stamp !== remoteStamp) {
          await source.downloadDb(dbPath);
          await appService.writeFile(stampPath, 'Cache', remoteStamp);
        }

        const { NativeDatabaseService } = await import('@/services/database/nativeDatabaseService');
        const db = await NativeDatabaseService.open(`sqlite:${dbPath}`);
        let loaded: CalibreBook[];
        try {
          loaded = await loadCalibreBooks(db);
        } finally {
          await db.close();
        }
        if (cancelled) return;
        booksById.current = new Map(loaded.map((b) => [b.id, b]));
        setBooks(loaded);
        setStatus('ready');
      } catch (e) {
        console.error('Calibre: failed to load the library', e);
        if (cancelled) return;
        setError(e instanceof Error ? e.message : String(e));
        setStatus('error');
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appService, libraryKey, _]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return books;
    return books.filter((b) =>
      [b.title, ...b.authors, b.series ?? '', ...b.tags].some((f) => f.toLowerCase().includes(q)),
    );
  }, [books, query]);

  const handleSelect = useCallback(async (book: CalibreBook) => {
    const source = sourceRef.current;
    if (!source) return;
    setSelected(book);
    setAcquisitions([]);
    try {
      const files = await source.listBookFiles(book.path);
      const byName = new Map(files.map((f) => [f.name.toLowerCase(), f.ref]));
      setAcquisitions(
        book.formats.flatMap(({ format, name }) => {
          const ref = byName.get(`${name}.${format.toLowerCase()}`.toLowerCase());
          return ref ? [{ href: `${FILE_PREFIX}${encodeURIComponent(ref)}`, format }] : [];
        }),
      );
    } catch (e) {
      console.error('Calibre: failed to list book files', e);
    }
  }, []);

  // Cards and the detail view ask for `calibre-cover:<id>`; the first request
  // downloads cover.jpg from the book's folder into the cache.
  const handleGenerateCachedImageUrl = useCallback(
    async (url: string, cacheVersion?: string) => {
      const source = sourceRef.current;
      const book = booksById.current.get(Number(url.slice(COVER_PREFIX.length)));
      if (!appService || !source || !book || !url.startsWith(COVER_PREFIX)) return url;
      const cachedPath = await appService.resolveFilePath(
        `calibre_cover_${book.id}_${md5(`${libraryKey}${cacheVersion ?? ''}`)}.jpg`,
        'Cache',
      );
      if (!(await appService.exists(cachedPath, 'None'))) {
        const files = await source.listBookFiles(book.path);
        const cover = files.find((f) => f.name.toLowerCase() === 'cover.jpg');
        if (!cover) throw new Error(`No cover.jpg for ${book.path}`);
        await source.downloadFile(cover.ref, cachedPath);
      }
      return appService.getImageURL(cachedPath);
    },
    [appService, libraryKey],
  );

  const handleDownload = useCallback(
    async (
      href: string,
      type?: string,
      onProgress?: (progress: { progress: number; total: number }) => void,
    ) => {
      const source = sourceRef.current;
      if (!appService || !libraryLoaded || !source || !selected) return;
      const ext = getFileExtFromMimeType(type);
      const dst = await appService.resolveFilePath(`${uniqueId()}${ext ? `.${ext}` : ''}`, 'Cache');
      await source.downloadFile(
        decodeURIComponent(href.slice(FILE_PREFIX.length)),
        dst,
        onProgress,
      );
      const { library, setLibrary } = useLibraryStore.getState();
      try {
        const book = await appService.importBook(dst, library);
        if (!book) return book;
        // Calibre's curated record wins over what the file embeds, series included.
        const publication = calibreBookToPublication(selected, { acquisitions: [] });
        applyOPDSMetadata(book, {
          ...getOPDSBookMetadata(publication),
          ...(selected.series
            ? { series: selected.series, seriesIndex: selected.seriesIndex }
            : {}),
        });
        setLibrary(library);
        appService.saveLibraryBooks(library);
        return book;
      } catch (importError) {
        console.error('Calibre: import failed', importError);
        throw new ImportError(importError);
      }
    },
    [appService, libraryLoaded, selected],
  );

  const publication = useMemo(
    () =>
      selected
        ? calibreBookToPublication(selected, {
            coverHref: selected.hasCover ? `${COVER_PREFIX}${selected.id}` : undefined,
            acquisitions,
          })
        : null,
    [selected, acquisitions],
  );

  return (
    <div className='bg-base-100 flex h-screen select-none flex-col'>
      <div
        className='z-40 flex w-full items-center gap-2 px-3 py-2'
        style={{
          paddingTop: `${(safeAreaInsets?.top || 0) + 8}px`,
          ...getHorizontalInsetStyle(safeAreaInsets, isIPhoneDuo),
        }}
      >
        <button
          type='button'
          aria-label={_('Back')}
          className='btn btn-ghost btn-sm btn-circle'
          onClick={goBack}
        >
          <IoChevronBack size={20} />
        </button>
        {selected ? (
          <h1 className='line-clamp-1 flex-1 text-base font-semibold'>{selected.title}</h1>
        ) : (
          <>
            <h1 className='line-clamp-1 text-base font-semibold'>
              {calibre?.libraryName || _('Calibre Library')}
            </h1>
            <input
              type='search'
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisible(PAGE_SIZE);
              }}
              placeholder={_('Search')}
              className='input input-sm eink-bordered ms-auto w-full max-w-xs'
            />
          </>
        )}
      </div>

      <main className='flex-1 overflow-auto'>
        {!configured ? (
          <div className='mx-auto max-w-md space-y-4 p-6'>
            <p className='text-base-content/70 text-sm'>
              {_('Choose where your Calibre library is.')}
            </p>
            <CalibreForm />
          </div>
        ) : status === 'loading' ? (
          <div className='flex h-full items-center justify-center'>
            <div className='loading loading-spinner loading-lg' />
          </div>
        ) : status === 'error' ? (
          <div className='mx-auto max-w-md p-6 text-center'>
            <h2 className='text-error mb-2 font-bold'>{_('Cannot Load Page')}</h2>
            <p className='text-base-content/70 text-sm'>{error}</p>
          </div>
        ) : publication ? (
          <PublicationView
            publication={publication}
            baseURL=''
            resolveURL={(url) => url}
            onNavigate={() => {}}
            onDownload={handleDownload}
            onGenerateCachedImageUrl={handleGenerateCachedImageUrl}
          />
        ) : (
          <div className='px-4 pb-6'>
            <div
              className={clsx(
                'grid gap-4',
                'grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]',
              )}
            >
              {filtered.slice(0, visible).map((book) => (
                <div
                  key={book.id}
                  role='none'
                  className='card cursor-pointer'
                  onClick={() => handleSelect(book)}
                >
                  <figure className='bg-base-200 relative aspect-[28/41] overflow-hidden rounded-sm shadow-md'>
                    <CachedImage
                      src={book.hasCover ? `${COVER_PREFIX}${book.id}` : null}
                      alt={book.title}
                      fill
                      className='object-cover'
                      sizes='(max-width: 640px) 33vw, 15vw'
                      cacheVersion={book.lastModified}
                      onGenerateCachedImageUrl={handleGenerateCachedImageUrl}
                    />
                  </figure>
                  <div className='py-2'>
                    <h3 className='card-title line-clamp-1 text-sm'>{book.title}</h3>
                    <p className='text-base-content/70 line-clamp-1 text-xs'>
                      {book.authors.join(' & ')}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            {visible < filtered.length && (
              <div className='mt-6 flex justify-center'>
                <button
                  type='button'
                  className='btn btn-ghost eink-bordered'
                  onClick={() => setVisible((v) => v + PAGE_SIZE)}
                >
                  {_('Show more')}
                </button>
              </div>
            )}
          </div>
        )}
      </main>
      <Toast />
    </div>
  );
}
