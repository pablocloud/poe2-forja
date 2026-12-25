mod engine;
mod library;
mod menu;

use base64::Engine as _;
use engine::{Engine, Job};
use flate2::{write::ZlibEncoder, Compression};
use library::{Library, Listing};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

type SharedEngine = Arc<Engine>;

async fn ask(engine: State<'_, SharedEngine>, job: Job) -> Result<String, String> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || engine.ask(job))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn catalog(engine: State<'_, SharedEngine>) -> Result<String, String> {
    ask(engine, Job::Catalog).await
}

#[tauri::command]
async fn tree(engine: State<'_, SharedEngine>) -> Result<String, String> {
    ask(engine, Job::Tree).await
}

#[tauri::command]
async fn generate(engine: State<'_, SharedEngine>, request: String) -> Result<String, String> {
    ask(engine, Job::Generate(request)).await
}

/// Loads a finished build in the engine so it can be edited.
#[tauri::command]
async fn open_build(engine: State<'_, SharedEngine>, build: String) -> Result<String, String> {
    ask(engine, Job::Open(build)).await
}

/// Applies one change to the open build and returns the whole build again.
#[tauri::command]
async fn edit_build(engine: State<'_, SharedEngine>, op: String) -> Result<String, String> {
    ask(engine, Job::Edit(op)).await
}

#[tauri::command]
async fn slot_options(engine: State<'_, SharedEngine>, query: String) -> Result<String, String> {
    ask(engine, Job::Options(query)).await
}

#[tauri::command]
async fn peek_node(engine: State<'_, SharedEngine>, query: String) -> Result<String, String> {
    ask(engine, Job::Peek(query)).await
}

#[tauri::command(async)]
fn library_list(library: State<'_, Library>) -> Result<Listing, String> {
    library.list()
}

#[tauri::command(async)]
fn library_read(library: State<'_, Library>, path: String) -> Result<String, String> {
    library.read(&path)
}

#[tauri::command(async)]
fn library_save(library: State<'_, Library>, folder: String, name: String, content: String, replace: bool) -> Result<String, String> {
    library.save(&folder, &name, &content, replace)
}

#[tauri::command(async)]
fn library_folder(library: State<'_, Library>, parent: String, name: String) -> Result<String, String> {
    library.create_folder(&parent, &name)
}

#[tauri::command(async)]
fn library_move(library: State<'_, Library>, from: String, folder: String, name: String) -> Result<String, String> {
    library.relocate(&from, &folder, &name)
}

#[tauri::command(async)]
fn library_delete(library: State<'_, Library>, path: String) -> Result<(), String> {
    library.delete(&path)
}

/// Puts the system menus in the language of the app ("es" or "en"). Only macOS has them.
#[tauri::command]
fn set_language(app: tauri::AppHandle, language: String) -> Result<(), String> {
    if cfg!(target_os = "macos") {
        let menu = menu::build(&app, &language).map_err(|e| e.to_string())?;
        app.set_menu(menu).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Code that Path of Building accepts in "Import from code".
#[tauri::command]
fn pob_code(xml: String) -> Result<String, String> {
    let mut enc = ZlibEncoder::new(Vec::new(), Compression::best());
    enc.write_all(xml.as_bytes()).map_err(|e| e.to_string())?;
    let bytes = enc.finish().map_err(|e| e.to_string())?;
    Ok(base64::engine::general_purpose::URL_SAFE.encode(bytes))
}

/// Folder where the game looks for BuildPlanner files, if it exists on this computer.
fn planner_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    let docs = app.path().document_dir().ok()?;
    let game = docs.join("My Games").join("Path of Exile 2");
    if !game.is_dir() {
        return None;
    }
    let dir = game.join("BuildPlanner");
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir)
}

/// Asks where to save and writes the file. Returns the path, or None if cancelled.
#[tauri::command]
async fn save_file(app: tauri::AppHandle, name: String, extension: String, content: String) -> Result<Option<String>, String> {
    let mut dialog = app
        .dialog()
        .file()
        .set_file_name(format!("{}.{extension}", library::clean_name(&name)))
        .add_filter(&extension, &[extension.as_str()]);
    if extension == "build" {
        if let Some(dir) = planner_dir(&app) {
            dialog = dialog.set_directory(dir);
        }
    }
    let picked = tauri::async_runtime::spawn_blocking(move || dialog.blocking_save_file())
        .await
        .map_err(|e| e.to_string())?;
    let Some(path) = picked else { return Ok(None) };
    let path = path.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, content).map_err(|e| e.to_string())?;
    Ok(Some(path.display().to_string()))
}

fn dev_engine_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("engine")
}

fn headless_engine_dir() -> PathBuf {
    if let Some(dir) = std::env::var_os("FORJA_ENGINE") {
        return dir.into();
    }
    let exe = std::env::current_exe().unwrap_or_default();
    let near = exe.parent().map(|p| p.to_path_buf()).unwrap_or_default();
    [near.join("engine"), near.join("../Resources/engine"), near.join("../lib/PoE2 Forja/engine")]
        .into_iter()
        .find(|p| p.join("host.lua").is_file())
        .unwrap_or_else(dev_engine_dir)
}

pub fn generate_headless(request: &str) -> Result<String, String> {
    Engine::start(headless_engine_dir(), Box::new(|_, _, _| {})).ask(Job::Generate(request.into()))
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let bundled = app.path().resource_dir()?.join("engine");
            let dir = if bundled.join("host.lua").is_file() { bundled } else { dev_engine_dir() };
            let handle = app.handle().clone();
            let engine = Engine::start(
                dir,
                Box::new(move |pct, key, detail| {
                    let _ = handle.emit("progress", (pct, key, detail));
                }),
            );
            app.manage(Arc::new(engine));
            app.manage(Library::new(app.path().app_data_dir()?.join("builds")));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            catalog, tree, generate, open_build, edit_build, slot_options, peek_node, pob_code, save_file, set_language,
            library_list, library_read, library_save, library_folder, library_move, library_delete
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar la aplicación");
}
