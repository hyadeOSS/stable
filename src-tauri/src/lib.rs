use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use uuid::Uuid;

const KERNEL_URL: &str = "http://127.0.0.1:3000";
// Why the kernel stopped (SERVER_EXIT_CODES in server.js).
const EXIT_SHUTDOWN: i32 = 20;
const EXIT_UPDATE_RESTART: i32 = 21;
const EXIT_KERNEL_REBOOT: i32 = 22;
const EXIT_INSTALL_UPDATE: i32 = 23;

struct KernelState {
    child: Mutex<Option<Child>>,
    keys_child: Mutex<Option<Child>>,
    shutdown_token: String,
    stopping: AtomicBool,
}

impl KernelState {
    // hyadeOS is closing: the kernel is not started again.
    fn stop(&self) {
        self.stopping.store(true, Ordering::SeqCst);
        kill(&self.child);
        kill(&self.keys_child);
    }
}

fn kill(slot: &Mutex<Option<Child>>) {
    if let Ok(mut guard) = slot.lock() {
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
        }
    }
}

fn clean_path(p: PathBuf) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let s = p.to_string_lossy();
        if let Some(stripped) = s.strip_prefix(r"\\?\") {
            return PathBuf::from(stripped);
        }
    }
    p
}

fn resolve_root_dir(app: &AppHandle) -> PathBuf {
    if let Ok(cwd) = std::env::current_dir() {
        if cwd.join("server.js").exists() {
            return clean_path(cwd);
        }
        if let Some(parent) = cwd.parent() {
            if parent.join("server.js").exists() {
                return clean_path(parent.to_path_buf());
            }
        }
    }
    if let Ok(res_dir) = app.path().resource_dir() {
        let up_dir = res_dir.join("_up_");
        if up_dir.join("server.js").exists() {
            return clean_path(up_dir);
        }
        if res_dir.join("server.js").exists() {
            return clean_path(res_dir);
        }
    }
    clean_path(std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")))
}

fn spawn_kernel(
    root_dir: &Path,
    instance_id: &str,
    shutdown_token: &str,
    update_marker: &Path,
    install: bool,
) -> Option<Child> {
    // The installer ships its own Node next to server.js, so the kernel starts on a PC without
    // Node.js; a development checkout falls back to the `node` on the PATH.
    let node_name = if cfg!(target_os = "windows") {
        "node.exe"
    } else {
        "node"
    };
    let bundled_node = root_dir.join(node_name);
    let node = if bundled_node.is_file() {
        bundled_node
    } else {
        PathBuf::from("node")
    };
    let mut cmd = Command::new(node);
    cmd.arg("server.js")
        .current_dir(root_dir)
        .env("HYADEOS_PORT", "3000")
        .env("HYADEOS_BACKEND_INSTANCE_ID", instance_id)
        .env("HYADEOS_MANAGED_BACKEND", "1")
        .env("HYADEOS_SHUTDOWN_TOKEN", shutdown_token)
        .env("HYADEOS_UPDATE_MARKER", update_marker)
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit());

    if install {
        cmd.env("HYADEOS_APPLY_STAGED", "1");
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    cmd.spawn()
        .map_err(|e| eprintln!("[tauri-launcher] Failed to start node server.js in {:?}: {}", root_dir, e))
        .ok()
}

fn http_client() -> Option<reqwest::Client> {
    reqwest::Client::builder().timeout(Duration::from_secs(2)).build().ok()
}

async fn kernel_answers(client: &reqwest::Client, instance_id: &str) -> bool {
    match client.get(format!("{KERNEL_URL}/api/system/health")).send().await {
        Ok(res) => match res.json::<serde_json::Value>().await {
            Ok(json) => json["status"] == "ok" && json["instanceId"] == instance_id,
            Err(_) => false,
        },
        Err(_) => false,
    }
}

// Starts the kernel and stays with it (on its own thread) as launcher.js does: an update asks for a second start in
// install mode, a reboot or a crash for a new start, and a shutdown closes hyadeOS.
fn keep_kernel_running(app: AppHandle, win: WebviewWindow, root_dir: PathBuf) {
    let state = app.state::<KernelState>();
    let client = http_client();
    let splash = win.url().ok();
    let mut install = false;
    let mut crashes = 0u32;

    while !state.stopping.load(Ordering::SeqCst) {
        let instance_id = Uuid::new_v4().to_string();
        let marker = std::env::temp_dir().join(format!("hyadeos-update-{instance_id}.json"));
        let child = spawn_kernel(&root_dir, &instance_id, &state.shutdown_token, &marker, install);
        if let Ok(mut guard) = state.child.lock() {
            *guard = child;
        }

        let mut ready = install; // install mode opens no port
        let code = loop {
            std::thread::sleep(Duration::from_millis(250));
            {
                let Ok(mut guard) = state.child.lock() else { return };
                match guard.as_mut().map(Child::try_wait) {
                    Some(Ok(None)) => {}
                    Some(Ok(Some(status))) => {
                        *guard = None;
                        break status.code();
                    }
                    _ => {
                        *guard = None;
                        break None; // never started, or stopped from here
                    }
                }
            }
            if let Some(client) = client.as_ref().filter(|_| !ready) {
                if tauri::async_runtime::block_on(kernel_answers(client, &instance_id)) {
                    ready = true;
                    crashes = 0;
                    let _ = win.navigate(Url::parse(&format!("{KERNEL_URL}/boot")).unwrap());
                }
            }
        };

        if state.stopping.load(Ordering::SeqCst) {
            return;
        }
        if code == Some(EXIT_SHUTDOWN) {
            state.stop();
            app.exit(0);
            return;
        }
        install = code == Some(EXIT_INSTALL_UPDATE);
        if let Some(mut url) = splash.clone() {
            url.set_query(if install { Some("update=1") } else { None });
            let _ = win.navigate(url);
        }
        match code {
            // A helper is putting the new server.js in place, and writes this file when it is done.
            Some(EXIT_UPDATE_RESTART) => {
                let deadline = Instant::now() + Duration::from_secs(70);
                while !marker.exists() && Instant::now() < deadline {
                    std::thread::sleep(Duration::from_millis(200));
                }
            }
            Some(EXIT_INSTALL_UPDATE) | Some(EXIT_KERNEL_REBOOT) => {}
            _ => {
                eprintln!("[tauri-launcher] the kernel stopped ({code:?}); starting it again");
                std::thread::sleep(Duration::from_millis(500 << crashes.min(4)));
                crashes += 1;
            }
        }
        let _ = std::fs::remove_file(&marker);
    }
}

// Asks the kernel to stop; its exit code tells keep_kernel_running what comes next.
async fn ask_kernel(app: &AppHandle, action: &str) -> bool {
    let (Some(client), Some(state)) = (http_client(), app.try_state::<KernelState>()) else {
        return false;
    };
    let token = state.shutdown_token.clone();
    match client.post(format!("{KERNEL_URL}/api/system/{action}")).bearer_auth(token).send().await {
        Ok(res) => res.status().is_success(),
        Err(_) => false,
    }
}

#[tauri::command]
fn set_privacy(window: tauri::WebviewWindow, on: bool) -> Result<bool, String> {
    window.set_content_protected(on).map_err(|e| e.to_string())?;
    Ok(on)
}

#[tauri::command]
async fn shutdown(app: AppHandle) -> Result<serde_json::Value, String> {
    if !ask_kernel(&app, "shutdown").await {
        // It does not answer: hyadeOS closes all the same.
        app.state::<KernelState>().stop();
        app.exit(0);
    }
    Ok(serde_json::json!({ "accepted": true }))
}

#[tauri::command]
async fn reboot(app: AppHandle) -> Result<serde_json::Value, String> {
    if !ask_kernel(&app, "reboot").await {
        kill(&app.state::<KernelState>().child);
    }
    Ok(serde_json::json!({ "accepted": true }))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![set_privacy, shutdown, reboot])
        .setup(move |app| {
            let app_handle = app.handle().clone();
            let root_dir = resolve_root_dir(&app_handle);

            app.manage(KernelState {
                child: Mutex::new(None),
                keys_child: Mutex::new(None),
                shutdown_token: Uuid::new_v4().to_string(),
                stopping: AtomicBool::new(false),
            });

            // The part of the Electron bridge (preload.js) that this shell can really do. What it cannot do is left
            // out, so the desktop says "Not available in this mode" instead of reporting something that never happened.
            let preload_shim = r#"
                (() => {
                    const keyListeners = [];
                    const switcherListeners = [];
                    const invoke = (command, args) => window.__TAURI__.core.invoke(command, args);

                    window.hyadeOSElectron = Object.freeze({
                        shutdown: () => invoke("shutdown"),
                        reboot: () => invoke("reboot"),
                        relaunch: () => invoke("reboot"),
                        setPrivacy: (on) => invoke("set_privacy", { on: !!on }).then((value) => ({ protected: value })),
                        onSystemKey: (cb) => { if (typeof cb === "function") keyListeners.push(cb); },
                        onShellSwitcher: (cb) => { if (typeof cb === "function") switcherListeners.push(cb); }
                    });
                    window.__hyadeosEmitKey = (k) => keyListeners.forEach(cb => { try { cb(String(k)); } catch {} });
                    window.__hyadeosEmitSwitcher = (dir) => switcherListeners.forEach(cb => { try { cb(String(dir)); } catch {} });

                    window.addEventListener("keydown", (e) => {
                        if (e.key === "Meta" || e.key === "Super" || e.key === "OS") {
                            e.preventDefault();
                            window.__hyadeosEmitKey("win");
                        } else if (e.metaKey && !e.altKey) {
                            const k = e.key.toLowerCase();
                            const combo = "win+" + (e.ctrlKey ? "ctrl+" : "") + (e.shiftKey ? "shift+" : "") + k;
                            e.preventDefault();
                            window.__hyadeosEmitKey(combo);
                        }
                    }, true);
                })();
                "#;

            let win = WebviewWindowBuilder::new(app, "overlay", WebviewUrl::App("boot.html".into()))
                .title("HyadeOS")
                .fullscreen(true)
                .decorations(false)
                .transparent(true)
                .always_on_top(true)
                .initialization_script(preload_shim)
                .build()
                .expect("failed to build overlay window");

            #[cfg(target_os = "windows")]
            if let Ok(hwnd) = win.hwnd() {
                let script_path = root_dir.join("lib").join("system-keys.ps1");
                if script_path.exists() {
                    let pid = std::process::id().to_string();
                    let hwnd_str = (hwnd.0 as usize).to_string();
                    use std::os::windows::process::CommandExt;
                    const CREATE_NO_WINDOW: u32 = 0x08000000;

                    if let Ok(mut ps) = Command::new("powershell.exe")
                        .args([
                            "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
                            "-File", script_path.to_str().unwrap(),
                            "-Window", &hwnd_str, "-ParentPid", &pid,
                        ])
                        .creation_flags(CREATE_NO_WINDOW)
                        .stdin(Stdio::piped())
                        .stdout(Stdio::piped())
                        .stderr(Stdio::inherit())
                        .spawn()
                    {
                        if let Some(mut stdin) = ps.stdin.take() {
                            std::thread::spawn(move || {
                                let _ = writeln!(stdin, "enable");
                                loop {
                                    std::thread::sleep(Duration::from_secs(60));
                                    if writeln!(stdin, "enable").is_err() {
                                        break;
                                    }
                                }
                            });
                        }
                        if let Some(stdout) = ps.stdout.take() {
                            let win_clone = win.clone();
                            std::thread::spawn(move || {
                                let reader = BufReader::new(stdout);
                                for line in reader.lines().map_while(Result::ok) {
                                    let key = line.trim();
                                    if key.is_empty() || key == "ready" {
                                        continue;
                                    }
                                    if key == "alt+tab" || key == "alt+shift+tab" {
                                        let dir = if key == "alt+tab" { "next" } else { "prev" };
                                        let js = format!("window.__hyadeosEmitSwitcher && window.__hyadeosEmitSwitcher({:?});", dir);
                                        let _ = win_clone.eval(&js);
                                    } else {
                                        let js = format!("window.__hyadeosEmitKey && window.__hyadeosEmitKey({:?});", key);
                                        let _ = win_clone.eval(&js);
                                    }
                                }
                            });
                        }
                        if let Some(state) = app.try_state::<KernelState>() {
                            if let Ok(mut guard) = state.keys_child.lock() {
                                *guard = Some(ps);
                            }
                        }
                    }
                }
            }

            std::thread::spawn(move || keep_kernel_running(app_handle, win, root_dir));

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                if let Some(state) = window.try_state::<KernelState>() {
                    state.stop();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
