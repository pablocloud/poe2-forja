//! Barra de menús de macOS en el idioma de la app. En Windows y Linux la app no tiene menús.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

use tauri::menu::{AboutMetadata, Menu, PredefinedMenuItem as Item, Submenu};
use tauri::{AppHandle, Runtime};

const NAME: &str = "PoE2 Forja";

/// La misma barra que pone Tauri de serie, que solo está en inglés.
pub fn build<R: Runtime>(app: &AppHandle<R>, language: &str) -> tauri::Result<Menu<R>> {
    let t = |es: &'static str, en: &'static str| if language == "es" { es } else { en };
    let about = AboutMetadata { name: Some(NAME.into()), version: Some(app.package_info().version.to_string()), ..Default::default() };
    let line = || Item::separator(app);
    let named = |es, en| format!("{} {NAME}", t(es, en));

    let main = Submenu::with_items(app, NAME, true, &[
        &Item::about(app, Some(&named("Acerca de", "About")), Some(about))?,
        &line()?,
        &Item::services(app, Some(t("Servicios", "Services")))?,
        &line()?,
        &Item::hide(app, Some(&named("Ocultar", "Hide")))?,
        &Item::hide_others(app, Some(t("Ocultar otros", "Hide Others")))?,
        &Item::show_all(app, Some(t("Mostrar todo", "Show All")))?,
        &line()?,
        &Item::quit(app, Some(&named("Salir de", "Quit")))?,
    ])?;
    let edit = Submenu::with_items(app, t("Edición", "Edit"), true, &[
        &Item::undo(app, Some(t("Deshacer", "Undo")))?,
        &Item::redo(app, Some(t("Rehacer", "Redo")))?,
        &line()?,
        &Item::cut(app, Some(t("Cortar", "Cut")))?,
        &Item::copy(app, Some(t("Copiar", "Copy")))?,
        &Item::paste(app, Some(t("Pegar", "Paste")))?,
        &Item::select_all(app, Some(t("Seleccionar todo", "Select All")))?,
    ])?;
    let view = Submenu::with_items(app, t("Visualización", "View"), true, &[
        &Item::fullscreen(app, Some(t("Pantalla completa", "Full Screen")))?,
    ])?;
    let window = Submenu::with_items(app, t("Ventana", "Window"), true, &[
        &Item::minimize(app, Some(t("Minimizar", "Minimize")))?,
        &Item::maximize(app, Some("Zoom"))?,
        &line()?,
        &Item::close_window(app, Some(t("Cerrar ventana", "Close Window")))?,
    ])?;
    Menu::with_items(app, &[&main, &edit, &view, &window])
}
