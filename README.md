# Calireader

A personal, offline, Android-only fork of [Readest](https://github.com/readest/readest) (AGPL-3.0, see `LICENSE`).
It is built for one use: reading a Calibre library kept on Google Drive or a WebDAV server, with good Chinese/Japanese vertical text.
The app id is still `com.bilingify.readest`; the display name is Calireader. Next.js 16 + Tauri v2, version 0.12.16.

## What changed

**Calibre library**
- Reads a Calibre library from Google Drive or a WebDAV server; its books show in the main shelf as stubs and download when opened ("downloaded only" filter).
- Covers, metadata and sync were rewritten for it (see Optimizations).

**Removed** (code deleted, not hidden)
- Readest account, cloud sync, payments, AI assistant, telemetry, self-updater, sharing, LocalSend, BookOrbit, OPDS.
- Readest Voice, custom speech services, Offline Audio, the audiobook player and the plan badges in Read Aloud.
- Every non-Android target: the desktop/iOS Rust code, CI, Docker, Nix, store files, workers, e2e and bench folders. 4,453 tracked files became 3,171.

**Reading**
- Bundled font: Huiwen Mincho AI v2.1 S2T (default book and UI font); Brother Deluxe 1350 only in the monospace list.
- Vertical text: its own vertical punctuation forms at their Unicode code points, centered middle dots and book-title marks, emphasis dots on the right and underlines on the left, tate-chu-yoko (2-3 digits, short Latin abbreviations; CLREQ rules, switchable in Layout), Bopomofo ruby with tone marks, and ‼ ⁇ ⁈ ⁉ for `!!` `??` `?!` `!?`.
- The app language follows the book's language.
- Option to turn off volume-key page turning while Read Aloud is open.
- TXT: Big5, GBK and Shift-JIS are told apart. A DRM-protected Kindle book is reported as such instead of showing garbage.

## Optimizations
- Drive/WebDAV: library listings are cached (also for NFC/NFD names), covers are reported in batches and skipped when a book has none, writes to the cached `metadata.db` are serialized, and libraries with more than 100 entries are paged.
- Stubs survive disconnect/reconnect; a stub download no longer overwrites the sync's changes; no half-written cover files.
- Less code to ship and load: no network services, no account flow, a minimal Rust entry point.

## Why this is a tablet app, not an e-reader app
It is not light enough for a dedicated e-ink reader.
- It runs in the Android WebView: a Next.js app plus the foliate-js renderer in JavaScript, so memory use and startup are far above a native reader.
- The release APK is about 81 MB, 14.8 MB of it the embedded font (a full CJK face with vertical forms).
- Page turns, animation and layout assume a normal LCD screen and a decent CPU. Settings have an e-ink mode, but it has not been tuned on real e-ink hardware.
- Tested on a Pixel 6 only.

A lighter native reader for e-ink is a separate project (Bambook).

## Build (Android, release only)
```
cd apps/readest-app
pnpm install && pnpm setup-vendors
pnpm exec dotenv -e .env.tauri -- tauri android build -t aarch64 --apk
```
Needs the Rust toolchain, Android SDK/NDK 26.1 and JDK 21. Test: `pnpm test`; types: `pnpm exec tsc --noEmit`.
The Google OAuth client id is a local edit in `tauri.conf.json`, `Info-ios.plist` and `AndroidManifest.xml`; do not commit it.
Known failing tests (environment, not code): 7 files, 28 tests (comics, EPUB cover fixtures, Yomitan and dictionary plugins).
