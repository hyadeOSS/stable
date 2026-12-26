fn main() {
    // Naming the commands makes a permission for each (allow-shutdown...). The desktop comes from the kernel's
    // address, which Tauri treats as remote: without them it may not call any command.
    let commands = tauri_build::AppManifest::new().commands(&["set_privacy", "shutdown", "reboot"]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands)).expect("failed to run tauri-build");
}
