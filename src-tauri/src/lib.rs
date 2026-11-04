//! The native side of Notetome: it hands files the OS opens with the app
//! ("Open with", a second launch, drag and drop) to the web side, and moves
//! deleted notes to the system trash. Everything else lives in the web code.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, WindowEvent};
use tauri_plugin_fs::FsExt;

/// Files waiting for the web side, which may not be listening yet.
#[derive(Default)]
struct PendingFiles(Mutex<Vec<String>>);

const TEXT_EXTENSIONS: [&str; 4] = ["md", "markdown", "txt", "text"];

fn is_text_file(path: &Path) -> bool {
    path.is_file()
        && path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| TEXT_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
}

/// Lets the web side read and write `paths`, then asks it to open them.
fn open_files(app: &AppHandle, paths: impl IntoIterator<Item = PathBuf>) {
    let scope = app.fs_scope();
    let mut opened = Vec::new();
    for path in paths {
        if is_text_file(&path) && scope.allow_file(&path).is_ok() {
            opened.push(path.to_string_lossy().into_owned());
        }
    }
    if opened.is_empty() {
        return;
    }
    app.state::<PendingFiles>().0.lock().unwrap().extend(opened);
    let _ = app.emit("open-files", ());
}

/// File arguments of a command line; the first one is the program itself.
fn file_args(args: &[String], cwd: &Path) -> Vec<PathBuf> {
    args.iter()
        .skip(1)
        .filter(|arg| !arg.starts_with('-'))
        .map(|arg| cwd.join(arg))
        .collect()
}

fn focus_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[tauri::command]
fn take_pending_files(pending: tauri::State<'_, PendingFiles>) -> Vec<String> {
    std::mem::take(&mut *pending.0.lock().unwrap())
}

/// Moves a note to the system trash; only files the app may already write to.
#[tauri::command]
fn move_to_trash(app: AppHandle, path: String) -> Result<(), String> {
    if !app.fs_scope().is_allowed(&path) {
        return Err(format!("Not allowed to remove {path}"));
    }
    trash::delete(&path).map_err(|err| err.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        // A second launch ("Open with" while running) hands its files to this one.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            open_files(app, file_args(&args, Path::new(&cwd)));
            focus_main(app);
        }))
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_persisted_scope::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .manage(PendingFiles::default())
        .invoke_handler(tauri::generate_handler![take_pending_files, move_to_trash])
        .setup(|app| {
            let args: Vec<String> = std::env::args().collect();
            let cwd = std::env::current_dir().unwrap_or_default();
            open_files(app.handle(), file_args(&args, &cwd));
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                open_files(window.app_handle(), paths.clone());
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Notetome");

    app.run(|_app, _event| {
        // macOS opens files through an event rather than arguments.
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        if let tauri::RunEvent::Opened { urls } = _event {
            open_files(_app, urls.into_iter().filter_map(|url| url.to_file_path().ok()));
        }
    });
}
