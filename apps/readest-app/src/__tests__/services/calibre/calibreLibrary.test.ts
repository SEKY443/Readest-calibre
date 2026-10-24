import { describe, expect, it } from 'vitest';
import { NodeDatabaseService } from '@/services/database/nodeDatabaseService';
import type { DatabaseService } from '@/types/database';
import { calibreBookToPublication, loadCalibreBooks } from '@/services/calibre/calibreLibrary';

// The slice of Calibre's metadata.db schema the reader touches, populated with
// two books: one fully described, one with only the mandatory columns.
const SCHEMA = `
  CREATE TABLE books (id INTEGER PRIMARY KEY, title TEXT, sort TEXT, timestamp TEXT,
    pubdate TEXT, series_index REAL, path TEXT, has_cover BOOL, last_modified TEXT, uuid TEXT);
  CREATE TABLE authors (id INTEGER PRIMARY KEY, name TEXT, sort TEXT);
  CREATE TABLE books_authors_link (id INTEGER PRIMARY KEY, book INTEGER, author INTEGER);
  CREATE TABLE series (id INTEGER PRIMARY KEY, name TEXT);
  CREATE TABLE books_series_link (id INTEGER PRIMARY KEY, book INTEGER, series INTEGER);
  CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT);
  CREATE TABLE books_tags_link (id INTEGER PRIMARY KEY, book INTEGER, tag INTEGER);
  CREATE TABLE publishers (id INTEGER PRIMARY KEY, name TEXT);
  CREATE TABLE books_publishers_link (id INTEGER PRIMARY KEY, book INTEGER, publisher INTEGER);
  CREATE TABLE languages (id INTEGER PRIMARY KEY, lang_code TEXT);
  CREATE TABLE books_languages_link (id INTEGER PRIMARY KEY, book INTEGER, lang_code INTEGER);
  CREATE TABLE comments (id INTEGER PRIMARY KEY, book INTEGER, text TEXT);
  CREATE TABLE identifiers (id INTEGER PRIMARY KEY, book INTEGER, type TEXT, val TEXT);
  CREATE TABLE data (id INTEGER PRIMARY KEY, book INTEGER, format TEXT, uncompressed_size INTEGER, name TEXT);

  INSERT INTO books VALUES
    (1, 'Dune', 'Dune', '2024-01-02 03:04:05+00:00', '1965-08-01 00:00:00+00:00', 1.0,
     'Frank Herbert/Dune (1)', 1, '2024-02-01 00:00:00+00:00', 'uuid-1'),
    (2, 'Loose Notes', 'Loose Notes', '2024-03-01 00:00:00+00:00', '0101-01-01 00:00:00+00:00', 1.0,
     'Unknown/Loose Notes (2)', 0, '2024-03-01 00:00:00+00:00', 'uuid-2');
  INSERT INTO authors VALUES (1, 'Frank Herbert', 'Herbert, Frank'), (2, 'Brian Herbert', 'Herbert, Brian');
  INSERT INTO books_authors_link VALUES (1, 1, 1), (2, 1, 2);
  INSERT INTO series VALUES (1, 'Dune Chronicles');
  INSERT INTO books_series_link VALUES (1, 1, 1);
  INSERT INTO tags VALUES (1, 'Science Fiction'), (2, 'Classic');
  INSERT INTO books_tags_link VALUES (1, 1, 1), (2, 1, 2);
  INSERT INTO publishers VALUES (1, 'Chilton Books');
  INSERT INTO books_publishers_link VALUES (1, 1, 1);
  INSERT INTO languages VALUES (1, 'eng');
  INSERT INTO books_languages_link VALUES (1, 1, 1);
  INSERT INTO comments VALUES (1, 1, '<div><p>Set on the desert planet Arrakis.</p></div>');
  INSERT INTO identifiers VALUES (1, 1, 'isbn', '9780441172719'), (2, 1, 'goodreads', '234225');
  INSERT INTO data VALUES (1, 1, 'EPUB', 1000, 'Dune - Frank Herbert'), (2, 1, 'PDF', 2000, 'Dune - Frank Herbert');
`;

// The same turso engine the app ships, so the SQL is checked against the real dialect.
const openFixture = async (): Promise<DatabaseService> => {
  const db = await NodeDatabaseService.open(':memory:');
  await db.batch(
    SCHEMA.split(';')
      .map((statement) => statement.trim())
      .filter(Boolean),
  );
  return db;
};

describe('loadCalibreBooks', () => {
  it('joins authors, series, tags, publisher, language, comments, identifiers and formats', async () => {
    const books = await loadCalibreBooks(await openFixture());
    const dune = books.find((b) => b.id === 1)!;
    expect(dune).toMatchObject({
      title: 'Dune',
      authors: ['Frank Herbert', 'Brian Herbert'],
      series: 'Dune Chronicles',
      seriesIndex: 1,
      tags: ['Science Fiction', 'Classic'],
      publisher: 'Chilton Books',
      languages: ['eng'],
      path: 'Frank Herbert/Dune (1)',
      hasCover: true,
      identifiers: { isbn: '9780441172719', goodreads: '234225' },
      description: '<div><p>Set on the desert planet Arrakis.</p></div>',
      formats: [
        { format: 'EPUB', name: 'Dune - Frank Herbert' },
        { format: 'PDF', name: 'Dune - Frank Herbert' },
      ],
    });
  });

  it('keeps a book that has no optional metadata, and drops Calibre\'s "undefined" pubdate', async () => {
    const books = await loadCalibreBooks(await openFixture());
    const loose = books.find((b) => b.id === 2)!;
    expect(loose.authors).toEqual([]);
    expect(loose.series).toBeUndefined();
    expect(loose.hasCover).toBe(false);
    expect(loose.formats).toEqual([]);
    expect(loose.pubdate).toBeUndefined();
  });
});

describe('calibreBookToPublication', () => {
  it('maps a book onto the OPDS publication the detail view renders', async () => {
    const dune = (await loadCalibreBooks(await openFixture())).find((b) => b.id === 1)!;
    const pub = calibreBookToPublication(dune, {
      coverHref: 'https://example.test/cover',
      acquisitions: [
        { href: 'https://example.test/epub', format: 'EPUB' },
        { href: 'https://example.test/pdf', format: 'PDF' },
      ],
    });
    expect(pub.metadata.title).toBe('Dune');
    expect(pub.metadata.author).toEqual([
      { name: 'Frank Herbert', links: [] },
      { name: 'Brian Herbert', links: [] },
    ]);
    expect(pub.metadata.publisher).toBe('Chilton Books');
    expect(pub.metadata.language).toEqual(['eng']);
    expect(pub.metadata.subject?.map((s) => s.name)).toEqual(['Science Fiction', 'Classic']);
    expect(pub.metadata.published).toBe('1965-08-01');
    expect(pub.metadata.identifier).toBe('urn:isbn:9780441172719');
    expect(pub.metadata.description).toContain('Arrakis');
    expect(pub.images).toEqual([
      { rel: 'http://opds-spec.org/image', href: 'https://example.test/cover' },
    ]);
    expect(pub.links).toEqual([
      expect.objectContaining({
        rel: 'http://opds-spec.org/acquisition',
        href: 'https://example.test/epub',
        type: 'application/epub+zip',
      }),
      expect.objectContaining({
        rel: 'http://opds-spec.org/acquisition',
        href: 'https://example.test/pdf',
        type: 'application/pdf',
      }),
    ]);
  });
});
