#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // `poe2-forja --generate '{"theme":"poison"}'` writes the build as JSON without opening a window.
    let args: Vec<String> = std::env::args().collect();
    if let Some(i) = args.iter().position(|a| a == "--generate") {
        let request = args.get(i + 1).cloned().unwrap_or_else(|| "{}".into());
        match poe2_forja::generate_headless(&request) {
            Ok(json) => println!("{json}"),
            Err(e) => {
                eprintln!("{e}");
                std::process::exit(1);
            }
        }
        return;
    }
    poe2_forja::run()
}
