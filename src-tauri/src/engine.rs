//! Runs the Lua engine (Path of Building + the generator) on its own thread.
//! LuaJIT states are not Send, so every request goes through a channel.

use flate2::{read::ZlibDecoder, write::ZlibEncoder, Compression};
use mlua::prelude::*;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Sender};
use std::sync::Mutex;

pub enum Job {
    Catalog,
    Tree,
    Generate(String),
    Open(String),
    Edit(String),
    Options(String),
    Peek(String),
}

type Reply = Sender<Result<String, String>>;
pub type Progress = Box<dyn Fn(f64, String, String) + Send>;

pub struct Engine {
    tx: Mutex<Sender<(Job, Reply)>>,
}

/// LuaJIT opens files through the C library. Relative paths keep it working on
/// Windows even when the install folder has non-ASCII characters.
fn enter(engine_dir: &Path) -> Result<(), String> {
    let src = engine_dir.join("pob").join("src");
    std::env::set_current_dir(&src).map_err(|e| format!("No se encuentra el motor en {}: {e}", src.display()))
}

fn boot(engine_dir: &Path, progress: Progress) -> Result<Lua, String> {
    enter(engine_dir)?;
    // The engine needs `debug` and `ffi`-level access to the standard library; it only runs bundled code.
    let lua = unsafe { Lua::unsafe_new() };
    let init = || -> LuaResult<()> {
        let g = lua.globals();
        g.set(
            "host_progress",
            lua.create_function(move |_, (pct, key, detail): (f64, String, String)| {
                progress(pct, key, detail);
                Ok(())
            })?,
        )?;
        g.set(
            "host_deflate",
            lua.create_function(|lua, data: LuaString| {
                let mut enc = ZlibEncoder::new(Vec::new(), Compression::best());
                enc.write_all(&data.as_bytes())?;
                lua.create_string(enc.finish()?)
            })?,
        )?;
        g.set(
            "host_inflate",
            lua.create_function(|lua, data: LuaString| {
                let mut out = Vec::new();
                ZlibDecoder::new(&*data.as_bytes()).read_to_end(&mut out)?;
                lua.create_string(out)
            })?,
        )?;
        lua.load("dofile('../../host.lua')").exec()
    };
    init().map_err(|e| e.to_string())?;
    Ok(lua)
}

fn run_job(lua: &Lua, job: Job) -> Result<String, String> {
    let g = lua.globals();
    let call = |name: &str, arg: Option<String>| -> LuaResult<String> {
        let f: LuaFunction = g.get(name)?;
        f.call(arg)
    };
    match job {
        Job::Catalog => call("forja_catalog", None),
        Job::Tree => call("forja_tree", None),
        Job::Generate(req) => call("forja_generate", Some(req)),
        Job::Open(build) => call("forja_open", Some(build)),
        Job::Edit(op) => call("forja_edit", Some(op)),
        Job::Options(slot) => call("forja_options", Some(slot)),
        Job::Peek(node) => call("forja_peek", Some(node)),
    }
    .map_err(|e| e.to_string())
}

impl Engine {
    pub fn start(engine_dir: PathBuf, progress: Progress) -> Self {
        let (tx, rx) = channel::<(Job, Reply)>();
        std::thread::Builder::new()
            .name("engine".into())
            .stack_size(32 * 1024 * 1024)
            .spawn(move || {
                let lua = boot(&engine_dir, progress);
                for (job, reply) in rx {
                    let result = match &lua {
                        Ok(lua) => run_job(lua, job),
                        Err(e) => Err(e.clone()),
                    };
                    let _ = reply.send(result);
                }
            })
            .expect("no se pudo crear el hilo del motor");
        Engine { tx: Mutex::new(tx) }
    }

    /// Blocks until the engine answers: call it from a worker thread.
    pub fn ask(&self, job: Job) -> Result<String, String> {
        let (reply, answer) = channel();
        self.tx
            .lock()
            .map_err(|_| "El motor se ha detenido".to_string())?
            .send((job, reply))
            .map_err(|_| "El motor se ha detenido".to_string())?;
        answer.recv().map_err(|_| "El motor se ha detenido".to_string())?
    }
}
