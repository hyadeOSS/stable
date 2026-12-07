use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use uuid::Uuid;

struct KernelState {
    child: Mutex<Option<Child>>,
    keys_child: Mutex<Option<Child>>,
    shutdown_token: String,
    root_dir: PathBuf,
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

fn spawn_kernel(root_dir: &Path, instance_id: &str, shutdown_token: &str) -> Option<Child> {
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
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit());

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

async fn perform_shutdown(app: &AppHandle) {
    let token = if let Some(state) = app.try_state::<KernelState>() {
        state.shutdown_token.clone()
    } else {
        String::new()
    };

    if let Ok(client) = reqwest::Client::builder().timeout(Duration::from_secs(2)).build() {
        let _ = client
            .post("http://127.0.0.1:3000/api/system/shutdown")
            .bearer_auth(&token)
            .send()
            .await;
    }

    if let Some(state) = app.try_state::<KernelState>() {
        if let Ok(mut guard) = state.child.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
            }
        }
        if let Ok(mut guard) = state.keys_child.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
            }
        }
    }
    app.exit(0);
}

async fn perform_reboot(app: &AppHandle) {
    let (token, root_dir) = if let Some(state) = app.try_state::<KernelState>() {
        (state.shutdown_token.clone(), state.root_dir.clone())
    } else {
        return;
    };

    if let Ok(client) = reqwest::Client::builder().timeout(Duration::from_secs(2)).build() {
        let _ = client
            .post("http://127.0.0.1:3000/api/system/reboot")
            .bearer_auth(&token)
            .send()
            .await;
    }

    if let Some(state) = app.try_state::<KernelState>() {
        if let Ok(mut guard) = state.child.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
            }
        }
    }

    let new_instance_id = Uuid::new_v4().to_string();
    let new_child = spawn_kernel(&root_dir, &new_instance_id, &token);
    if let Some(state) = app.try_state::<KernelState>() {
        if let Ok(mut guard) = state.child.lock() {
            *guard = new_child;
        }
    }

    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        let poll_client = reqwest::Client::builder()
            .timeout(Duration::from_secs(1))
            .build()
            .unwrap();
        loop {
            if let Ok(res) = poll_client
                .get("http://127.0.0.1:3000/api/system/health")
                .send()
                .await
            {
                if let Ok(json) = res.json::<serde_json::Value>().await {
                    if json["status"] == "ok" && json["instanceId"] == new_instance_id {
                        if let Some(win) = app_clone.get_webview_window("overlay") {
                            let _ = win.navigate(Url::parse("http://127.0.0.1:3000/boot").unwrap());
                        }
                        break;
                    }
                }
            }
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
    });
}

#[tauri::command]
fn set_privacy(window: tauri::WebviewWindow, on: bool) -> Result<bool, String> {
    window.set_content_protected(on).map_err(|e| e.to_string())?;
    Ok(on)
}

#[tauri::command]
async fn shutdown(app: AppHandle) -> Result<serde_json::Value, String> {
    perform_shutdown(&app).await;
    Ok(serde_json::json!({ "accepted": true }))
}

#[tauri::command]
async fn reboot(app: AppHandle) -> Result<serde_json::Value, String> {
    perform_reboot(&app).await;
    Ok(serde_json::json!({ "accepted": true }))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let instance_id = Uuid::new_v4().to_string();
    let shutdown_token = Uuid::new_v4().to_string();
    let control_token = Uuid::new_v4().to_string();

    let std_listener = std::net::TcpListener::bind("127.0.0.1:0")
        .expect("failed to bind local control port");
    std_listener.set_nonblocking(true).unwrap();
    let control_port = std_listener.local_addr().unwrap().port();

    let control_token_for_server = control_token.clone();
    let control_token_for_js = control_token.clone();

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![set_privacy, shutdown, reboot])
        .setup(move |app| {
            let app_handle = app.handle().clone();
            let root_dir = resolve_root_dir(&app_handle);
            let child = spawn_kernel(&root_dir, &instance_id, &shutdown_token);

            app.manage(KernelState {
                child: Mutex::new(child),
                keys_child: Mutex::new(None),
                shutdown_token,
                root_dir: root_dir.clone(),
            });

            // Local control server for top-level window + all nested iframes
            let app_for_ctrl = app_handle.clone();
            tauri::async_runtime::spawn(async move {
                let listener = TcpListener::from_std(std_listener).unwrap();
                while let Ok((mut stream, _)) = listener.accept().await {
                    let token_expected = control_token_for_server.clone();
                    let app_inner = app_for_ctrl.clone();
                    tokio::spawn(async move {
                        let mut buf = [0u8; 2048];
                        if let Ok(n) = stream.read(&mut buf).await {
                            let req = String::from_utf8_lossy(&buf[..n]);
                            let first_line = req.lines().next().unwrap_or("");
                            let authorized = req.contains(&format!("Bearer {}", token_expected));

                            let response = if first_line.starts_with("OPTIONS ") {
                                "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: POST, OPTIONS\r\nAccess-Control-Allow-Headers: Authorization, Content-Type\r\nContent-Length: 0\r\n\r\n"
                            } else if authorized && first_line.starts_with("POST /shutdown") {
                                let app_shutdown = app_inner.clone();
                                tauri::async_runtime::spawn(async move {
                                    tokio::time::sleep(Duration::from_millis(50)).await;
                                    perform_shutdown(&app_shutdown).await;
                                });
                                "HTTP/1.1 200 OK\r\nAccess-Control-Allow-Origin: *\r\nContent-Type: application/json\r\nContent-Length: 17\r\n\r\n{\"accepted\":true}"
                            } else if authorized && first_line.starts_with("POST /reboot") {
                                let app_reboot = app_inner.clone();
                                tauri::async_runtime::spawn(async move {
                                    tokio::time::sleep(Duration::from_millis(50)).await;
                                    perform_reboot(&app_reboot).await;
                                });
                                "HTTP/1.1 200 OK\r\nAccess-Control-Allow-Origin: *\r\nContent-Type: application/json\r\nContent-Length: 17\r\n\r\n{\"accepted\":true}"
                            } else {
                                "HTTP/1.1 403 Forbidden\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\n\r\n"
                            };
                            let _ = stream.write_all(response.as_bytes()).await;
                        }
                    });
                }
            });

            let preload_shim = format!(
                r#"
                (() => {{
                    const CTRL_URL = "http://127.0.0.1:{port}";
                    const CTRL_TOKEN = "{token}";
                    const keyListeners = [];
                    const switcherListeners = [];
                    const noopAsync = async () => ({{}});

                    const postControl = async (endpoint) => {{
                        const res = await fetch(CTRL_URL + endpoint, {{
                            method: "POST",
                            headers: {{ "Authorization": "Bearer " + CTRL_TOKEN }}
                        }});
                        return res.ok ? res.json() : {{ accepted: false }};
                    }};

                    const bridge = Object.freeze({{
                        shutdown: () => postControl("/shutdown"),
                        reboot: () => postControl("/reboot"),
                        setPrivacy: (on) => window.__TAURI__?.core?.invoke ? window.__TAURI__.core.invoke("set_privacy", {{ on: !!on }}) : Promise.resolve({{ protected: false }}),
                        onSystemKey: (cb) => {{ if (typeof cb === "function") keyListeners.push(cb); }},
                        onShellSwitcher: (cb) => {{ if (typeof cb === "function") switcherListeners.push(cb); }},
                        onBrowserOpenTab: () => {{}},
                        onBrowserShortcut: () => {{}},
                        onRestartNeeded: () => {{}},
                        relaunch: () => postControl("/reboot"),
                        clearBrowserData: noopAsync,
                        capture: async () => "",
                        insertText: async () => true,
                        clipboardHistory: Object.freeze({{ list: async () => [], clear: async () => true, paste: async () => true }}),
                        browserExtensions: Object.freeze({{ list: async () => [], install: noopAsync, loadUnpacked: noopAsync, setEnabled: noopAsync, remove: noopAsync }}),
                        kernelRecovery: Object.freeze({{ getState: noopAsync, retry: noopAsync, rollback: noopAsync, repairDependencies: noopAsync, openLogFolder: noopAsync, sendReport: noopAsync, quit: () => postControl("/shutdown") }})
                    }});

                    window.hyadeOSElectron = bridge;
                    window.__hyadeosEmitKey = (k) => keyListeners.forEach(cb => {{ try {{ cb(String(k)); }} catch {{}} }});
                    window.__hyadeosEmitSwitcher = (dir) => switcherListeners.forEach(cb => {{ try {{ cb(String(dir)); }} catch {{}} }});

                    const attachToFrames = () => {{
                        document.querySelectorAll("iframe").forEach(frame => {{
                            try {{
                                if (frame.contentWindow && !frame.contentWindow.hyadeOSElectron) {{
                                    frame.contentWindow.hyadeOSElectron = bridge;
                                }}
                            }} catch {{}}
                        }});
                    }};
                    setInterval(attachToFrames, 300);

                    window.addEventListener("keydown", (e) => {{
                        if (e.key === "Meta" || e.key === "Super" || e.key === "OS") {{
                            e.preventDefault();
                            window.__hyadeosEmitKey("win");
                        }} else if (e.metaKey && !e.altKey) {{
                            const k = e.key.toLowerCase();
                            const combo = "win+" + (e.ctrlKey ? "ctrl+" : "") + (e.shiftKey ? "shift+" : "") + k;
                            e.preventDefault();
                            window.__hyadeosEmitKey(combo);
                        }}
                    }}, true);
                }})();
                "#,
                port = control_port,
                token = control_token_for_js
            );

            let win = WebviewWindowBuilder::new(app, "overlay", WebviewUrl::App("boot.html".into()))
                .title("HyadeOS")
                .fullscreen(true)
                .decorations(false)
                .transparent(true)
                .always_on_top(true)
                .initialization_script(&preload_shim)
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

            let expected_id = instance_id.clone();
            tauri::async_runtime::spawn(async move {
                let client = reqwest::Client::builder().timeout(Duration::from_secs(1)).build().unwrap();
                loop {
                    if let Ok(res) = client.get("http://127.0.0.1:3000/api/system/health").send().await {
                        if let Ok(json) = res.json::<serde_json::Value>().await {
                            if json["status"] == "ok" && json["instanceId"] == expected_id {
                                let _ = win.navigate(Url::parse("http://127.0.0.1:3000/boot").unwrap());
                                break;
                            }
                        }
                    }
                    tokio::time::sleep(Duration::from_millis(250)).await;
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                if let Some(state) = window.try_state::<KernelState>() {
                    if let Ok(mut guard) = state.child.lock() {
                        if let Some(mut child) = guard.take() { let _ = child.kill(); }
                    }
                    if let Ok(mut guard) = state.keys_child.lock() {
                        if let Some(mut child) = guard.take() { let _ = child.kill(); }
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
