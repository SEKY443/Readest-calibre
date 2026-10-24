import type { DatabaseService } from '@/types/database';
import { REL, type OPDSPublication } from '@/types/opds';
import { getMimeTypeFromFileExt } from '@/libs/document';

export interface CalibreFormat {
  /** Upper-case Calibre format tag, e.g. `EPUB`. */
  format: string;
  /** File stem inside the book folder; the file is `<name>.<format lowercased>`. */
  name: string;
}

export interface CalibreBook {
  id: number;
  title: string;
  authors: string[];
  series?: string;
  seriesIndex?: number;
  tags: string[];
  publisher?: string;
  languages: string[];
  /** Folder relative to the library root: `Author/Title (id)`. */
  path: string;
  hasCover: boolean;
  /** ISO date (`YYYY-MM-DD`) of publication, absent when Calibre has none. */
  pubdate?: string;
  /** Calibre's last-modified timestamp; keys the cover cache. */
  lastModified?: string;
  /** Comments column: Calibre stores it as an HTML fragment. */
  description?: string;
  identifiers: Record<string, string>;
  formats: CalibreFormat[];
}

// A type alias, not an interface: `select<T>` needs an index-signature-compatible shape.
type BookRow = {
  id: number;
  title: string;
  sort: string | null;
  series_index: number | null;
  path: string;
  has_cover: number | null;
  pubdate: string | null;
  last_modified: string | null;
};

type LinkRow = { book: number; value: string };

const groupLinks = (rows: LinkRow[]): Map<number, string[]> => {
  const grouped = new Map<number, string[]>();
  for (const { book, value } of rows) {
    const list = grouped.get(book);
    if (list) list.push(value);
    else grouped.set(book, [value]);
  }
  return grouped;
};

// Calibre writes 0101-01-01 for "no publication date".
const toPubdate = (raw: string | null): string | undefined => {
  const day = raw?.slice(0, 10);
  if (!day || Number(day.slice(0, 4)) < 1000) return undefined;
  return day;
};

/**
 * Read every book of a Calibre `metadata.db`. One query per table, joined here,
 * so the SQL stays inside what every SQLite engine we ship supports (no
 * `group_concat`, no custom collations).
 */
export const loadCalibreBooks = async (db: DatabaseService): Promise<CalibreBook[]> => {
  const links = (sql: string) => db.select<LinkRow>(sql);
  const [books, authors, series, tags, publishers, languages, comments, identifiers, data] =
    await Promise.all([
      db.select<BookRow>(
        'SELECT id, title, sort, series_index, path, has_cover, pubdate, last_modified FROM books',
      ),
      links(
        'SELECT l.book AS book, a.name AS value FROM books_authors_link l JOIN authors a ON a.id = l.author ORDER BY l.id',
      ),
      links(
        'SELECT l.book AS book, s.name AS value FROM books_series_link l JOIN series s ON s.id = l.series',
      ),
      links(
        'SELECT l.book AS book, t.name AS value FROM books_tags_link l JOIN tags t ON t.id = l.tag ORDER BY l.id',
      ),
      links(
        'SELECT l.book AS book, p.name AS value FROM books_publishers_link l JOIN publishers p ON p.id = l.publisher',
      ),
      links(
        'SELECT l.book AS book, g.lang_code AS value FROM books_languages_link l JOIN languages g ON g.id = l.lang_code ORDER BY l.id',
      ),
      links('SELECT book, text AS value FROM comments'),
      db.select<{ book: number; type: string; val: string }>(
        'SELECT book, type, val FROM identifiers ORDER BY id',
      ),
      db.select<{ book: number; format: string; name: string }>(
        'SELECT book, format, name FROM data ORDER BY id',
      ),
    ]);

  const authorsBy = groupLinks(authors);
  const seriesBy = groupLinks(series);
  const tagsBy = groupLinks(tags);
  const publisherBy = groupLinks(publishers);
  const languagesBy = groupLinks(languages);
  const commentBy = groupLinks(comments);
  const identifiersBy = new Map<number, Record<string, string>>();
  for (const { book, type, val } of identifiers) {
    identifiersBy.set(book, { ...identifiersBy.get(book), [type]: val });
  }
  const formatsBy = new Map<number, CalibreFormat[]>();
  for (const { book, format, name } of data) {
    formatsBy.set(book, [...(formatsBy.get(book) ?? []), { format: format.toUpperCase(), name }]);
  }

  return books
    .slice()
    .sort((a, b) => (a.sort ?? a.title).localeCompare(b.sort ?? b.title))
    .map((row) => ({
      id: row.id,
      title: row.title,
      authors: authorsBy.get(row.id) ?? [],
      series: seriesBy.get(row.id)?.[0],
      seriesIndex: seriesBy.has(row.id) ? (row.series_index ?? undefined) : undefined,
      tags: tagsBy.get(row.id) ?? [],
      publisher: publisherBy.get(row.id)?.[0],
      languages: languagesBy.get(row.id) ?? [],
      path: row.path,
      hasCover: !!row.has_cover,
      pubdate: toPubdate(row.pubdate),
      lastModified: row.last_modified ?? undefined,
      description: commentBy.get(row.id)?.[0],
      identifiers: identifiersBy.get(row.id) ?? {},
      formats: formatsBy.get(row.id) ?? [],
    }));
};

export interface CalibrePublicationLinks {
  coverHref?: string;
  acquisitions: { href: string; format: string }[];
}

/** Shape a Calibre book as the OPDS publication the catalog detail view renders. */
export const calibreBookToPublication = (
  book: CalibreBook,
  { coverHref, acquisitions }: CalibrePublicationLinks,
): OPDSPublication => {
  const isbn = book.identifiers['isbn'];
  return {
    metadata: {
      id: String(book.id),
      updated: book.lastModified,
      title: book.title,
      description: book.description,
      author: book.authors.map((name) => ({ name, links: [] })),
      publisher: book.publisher,
      published: book.pubdate,
      language: book.languages,
      identifier: isbn ? `urn:isbn:${isbn}` : undefined,
      subject: book.tags.map((name) => ({ name })),
    },
    links: acquisitions.map(({ href, format }) => ({
      rel: REL.ACQ,
      href,
      type: getMimeTypeFromFileExt(format.toLowerCase()),
    })),
    images: coverHref ? [{ rel: REL.COVER[0], href: coverHref }] : [],
  };
};
