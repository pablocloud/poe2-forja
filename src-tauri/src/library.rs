//! Saved builds: one JSON file per build, in real folders inside the app data directory.
//! Paths from the interface are relative to that directory and use "/".

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

const EXT: &str = "json";

#[derive(Serialize)]
pub struct Entry {
    path: String,
    name: String,
    /// Milliseconds since 1970
    modified: u64,
    meta: Value,
}

#[derive(Serialize, Default)]
pub struct Listing {
    folders: Vec<String>,
    builds: Vec<Entry>,
}

/// The summary at the start of a file; the rest of the build is skipped while reading.
#[derive(Deserialize)]
struct Head {
    #[serde(default)]
    meta: Value,
}

pub struct Library {
    root: PathBuf,
}

/// Name that is valid as a file on every system.
pub fn clean_name(name: &str) -> String {
    let s: String = name.chars().map(|c| if c.is_control() || "\\/:*?\"<>|".contains(c) { '-' } else { c }).take(100).collect();
    let s = s.trim_start_matches(|c: char| c == '.' || c.is_whitespace()).trim_end_matches(|c: char| c == '.' || c.is_whitespace());
    let stem = s.split('.').next().unwrap_or_default().trim_end().to_ascii_uppercase();
    let numbered = stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.ends_with(|c: char| c.is_ascii_digit());
    if numbered || ["CON", "PRN", "AUX", "NUL"].contains(&stem.as_str()) {
        return format!("_{s}");
    }
    s.to_string()
}

fn text(e: std::io::Error) -> String {
    e.to_string()
}

impl Library {
    pub fn new(root: PathBuf) -> Self {
        Library { root }
    }

    /// Never leaves the library, whatever the path says.
    fn at(&self, rel: &str) -> Result<PathBuf, String> {
        let rel = Path::new(rel);
        if rel.components().all(|c| matches!(c, Component::Normal(_))) {
            Ok(self.root.join(rel))
        } else {
            Err("Ruta no válida".into())
        }
    }

    /// Same, but refusing the library folder itself.
    fn item(&self, rel: &str) -> Result<PathBuf, String> {
        if rel.is_empty() {
            return Err("Ruta no válida".into());
        }
        self.at(rel)
    }

    fn rel(&self, path: &Path) -> String {
        let parts = path.strip_prefix(&self.root).unwrap_or(path).components();
        parts.map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/")
    }

    pub fn list(&self) -> Result<Listing, String> {
        fs::create_dir_all(&self.root).map_err(text)?;
        let mut out = Listing::default();
        self.walk(&self.root, &mut out)?;
        out.folders.sort_by_key(|f| f.to_lowercase());
        out.builds.sort_by_key(|b| b.name.to_lowercase());
        Ok(out)
    }

    fn walk(&self, dir: &Path, out: &mut Listing) -> Result<(), String> {
        for entry in fs::read_dir(dir).map_err(text)? {
            let entry = entry.map_err(text)?;
            let path = entry.path();
            if entry.file_name().to_string_lossy().starts_with('.') {
                continue;
            }
            let kind = entry.file_type().map_err(text)?;
            if kind.is_dir() {
                out.folders.push(self.rel(&path));
                self.walk(&path, out)?;
            } else if kind.is_file() && path.extension().is_some_and(|e| e == EXT) {
                // a damaged file does not hide the others
                let Ok(content) = fs::read(&path) else { continue };
                let Ok(head) = serde_json::from_slice::<Head>(&content) else { continue };
                let modified = entry.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(UNIX_EPOCH).ok());
                out.builds.push(Entry {
                    path: self.rel(&path),
                    name: path.file_stem().unwrap_or_default().to_string_lossy().into_owned(),
                    modified: modified.map_or(0, |d| d.as_millis() as u64),
                    meta: head.meta,
                });
            }
        }
        Ok(())
    }

    pub fn read(&self, path: &str) -> Result<String, String> {
        fs::read_to_string(self.item(path)?).map_err(text)
    }

    /// Writes a build and returns its path. "EXISTS" if there is one with that name and `replace` is false.
    pub fn save(&self, folder: &str, name: &str, content: &str, replace: bool) -> Result<String, String> {
        let name = clean_name(name);
        if name.is_empty() {
            return Err("Escribe un nombre".into());
        }
        let dir = self.at(folder)?;
        let path = dir.join(format!("{name}.{EXT}"));
        if path.exists() && !replace {
            return Err("EXISTS".into());
        }
        fs::create_dir_all(&dir).map_err(text)?;
        // written aside first: a crash halfway does not spoil the build that was there
        let temp = dir.join(format!(".{name}.tmp"));
        fs::write(&temp, content).map_err(text)?;
        fs::rename(&temp, &path).map_err(text)?;
        Ok(self.rel(&path))
    }

    pub fn create_folder(&self, parent: &str, name: &str) -> Result<String, String> {
        let name = clean_name(name);
        if name.is_empty() {
            return Err("Escribe un nombre".into());
        }
        let path = self.at(parent)?.join(name);
        if path.exists() {
            return Err("EXISTS".into());
        }
        fs::create_dir_all(&path).map_err(text)?;
        Ok(self.rel(&path))
    }

    /// Renames or moves a build or a folder. Returns its new path.
    pub fn relocate(&self, from: &str, folder: &str, name: &str) -> Result<String, String> {
        let source = self.item(from)?;
        let name = clean_name(name);
        if name.is_empty() {
            return Err("Escribe un nombre".into());
        }
        let is_dir = source.is_dir();
        let dir = self.at(folder)?;
        if is_dir && dir.starts_with(&source) {
            return Err("Una carpeta no se puede mover dentro de sí misma".into());
        }
        let target = dir.join(if is_dir { name } else { format!("{name}.{EXT}") });
        if target == source {
            return Ok(from.into());
        }
        // on Mac and Windows "abc" and "Abc" are the same file: that is a rename, not a clash
        let same = target.canonicalize().ok().is_some_and(|t| source.canonicalize().ok() == Some(t));
        if target.exists() && !same {
            return Err("EXISTS".into());
        }
        fs::create_dir_all(&dir).map_err(text)?;
        fs::rename(&source, &target).map_err(text)?;
        Ok(self.rel(&target))
    }

    pub fn delete(&self, path: &str) -> Result<(), String> {
        let path = self.item(path)?;
        if path.is_dir() { fs::remove_dir_all(path) } else { fs::remove_file(path) }.map_err(text)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn library(name: &str) -> Library {
        let root = std::env::temp_dir().join(format!("forja-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        Library::new(root)
    }

    const BUILD: &str = r#"{"meta":{"level":90},"build":{"xml":"…"}}"#;

    #[test]
    fn saves_lists_moves_and_deletes() {
        let l = library("flow");
        assert!(l.list().unwrap().builds.is_empty());
        assert_eq!(l.save("Liga/Arcos", "Mi build", BUILD, false).unwrap(), "Liga/Arcos/Mi build.json");
        assert_eq!(l.save("Liga/Arcos", "Mi build", BUILD, false).unwrap_err(), "EXISTS");
        l.save("Liga/Arcos", "Mi build", BUILD, true).unwrap();
        l.save("", "Suelta", BUILD, false).unwrap();
        let all = l.list().unwrap();
        assert_eq!(all.folders, ["Liga", "Liga/Arcos"]);
        assert_eq!(all.builds.iter().map(|b| b.path.as_str()).collect::<Vec<_>>(), ["Liga/Arcos/Mi build.json", "Suelta.json"]);
        assert_eq!(all.builds[0].meta["level"], 90);
        assert_eq!(l.read("Suelta.json").unwrap(), BUILD);

        assert_eq!(l.relocate("Suelta.json", "Liga", "v1.5").unwrap(), "Liga/v1.5.json");
        assert_eq!(l.relocate("Liga/v1.5.json", "Liga/Arcos", "Mi build").unwrap_err(), "EXISTS");
        assert_eq!(l.relocate("Liga/v1.5.json", "Liga", "V1.5").unwrap(), "Liga/V1.5.json");
        assert!(l.relocate("Liga", "Liga/Arcos", "Liga").is_err());
        assert_eq!(l.relocate("Liga", "", "Liga 2").unwrap(), "Liga 2");
        assert_eq!(l.create_folder("", "Liga 2").unwrap_err(), "EXISTS");
        l.delete("Liga 2").unwrap();
        let all = l.list().unwrap();
        assert!(all.folders.is_empty() && all.builds.is_empty());
        fs::remove_dir_all(&l.root).unwrap();
    }

    #[test]
    fn stays_inside_the_library() {
        let l = library("paths");
        for bad in ["../x.json", "a/../../x", "/etc/passwd", "", "."] {
            assert!(l.read(bad).is_err() && l.delete(bad).is_err() && l.relocate(bad, "", "x").is_err(), "{bad}");
        }
        assert!(l.save("..", "x", BUILD, true).is_err());
        assert_eq!(l.save("", "../a:b", BUILD, false).unwrap(), "-a-b.json");
        fs::remove_dir_all(&l.root).unwrap();
    }

    #[test]
    fn damaged_files_do_not_hide_the_rest() {
        let l = library("damaged");
        l.save("", "buena", BUILD, false).unwrap();
        l.save("", "rota", "{\"meta\":", false).unwrap();
        assert_eq!(l.list().unwrap().builds.len(), 1);
        fs::remove_dir_all(&l.root).unwrap();
    }

    #[test]
    fn names_work_on_every_system() {
        assert_eq!(clean_name("  Titan / maza?. "), "Titan - maza-");
        assert_eq!(clean_name("con"), "_con");
        assert_eq!(clean_name("COM1.v2"), "_COM1.v2");
        assert_eq!(clean_name("Congelación"), "Congelación");
        assert_eq!(clean_name("..."), "");
    }
}
