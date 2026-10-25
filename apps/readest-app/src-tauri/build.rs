use std::env;

fn main() {
    let target_os = env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    if target_os == "android" {
        // The NDK linker emits no build id by default; a stable id lets a stripped
        // library be matched to its debug files.
        println!("cargo:rustc-link-arg=-Wl,--build-id=sha1");
    }

    // Declare the app's own (non-plugin) commands in the ACL app manifest. With a
    // manifest defined, the main window resolves app commands through the ACL, so
    // capabilities/default.json must grant them too.
    // Keep this list in sync with the generate_handler! list in lib.rs.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "start_server",
            "download_file",
            "upload_file",
            "get_environment_variable",
            "get_executable_dir",
            "get_webview_version",
            "allow_paths_in_scopes",
            "optimize_cover_thumbnails",
            "read_dir",
            "write_backup_zip",
            "extract_backup_zip",
            "parse_epub_metadata",
            "extract_epub_cover_full",
            "parse_epub_full",
            "get_comic_page_sizes",
            "parse_mobi_metadata",
            "extract_mobi_cover_full",
            "parse_pdf_metadata",
            "render_pdf_cover",
        ]),
    ))
    .expect("failed to run tauri-build");
}
