//! 桌面端增强能力：全局快捷键、文件夹监听、多窗口、快捷问答浮窗、剪贴板、截图。
//!
//! 平台分层：
//! - 桌面（Windows/macOS/Linux/鸿蒙 PC）：全部实现；
//! - 移动（Android/iOS/鸿蒙手机）：托盘/快捷键/多窗口/浮窗在移动端没有对应概念，
//!   这里提供返回明确错误的**同名命令**，保证 `generate_handler!` 在两端都能编译，
//!   前端拿到错误后自然降级（能力矩阵本来就不声明这些能力）。
//!
//! 事件名统一带 `weknoraq://` 前缀，避免与插件自身事件冲突。

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter, State, WindowEvent};
use tauri_plugin_clipboard_manager::ClipboardExt;

#[cfg(desktop)]
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
#[cfg(desktop)]
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

pub const SHORTCUT_EVENT: &str = "weknoraq://shortcut";
pub const FOLDER_EVENT: &str = "weknoraq://folder-changed";

/// 快捷问答浮窗的默认唤起键：Cmd/Ctrl+Shift+Space。
pub const QUICK_ASK_ACCELERATOR: &str = "CommandOrControl+Shift+Space";
pub const QUICK_ASK_LABEL: &str = "quick-ask";

/// 截图落盘后的最大回读大小（截图 PNG 通常 < 8MB）。
#[cfg(desktop)]
const MAX_SCREENSHOT_BYTES: u64 = 32 * 1024 * 1024;

#[cfg(not(desktop))]
const MOBILE_UNSUPPORTED: &str = "移动端不支持该能力";

/// 文件夹监听登记表：key 由前端指定，便于多目录并存与精确停止。
#[derive(Default)]
pub struct WatchRegistry {
    watchers: Mutex<HashMap<String, RecommendedWatcher>>,
}

#[cfg(desktop)]
fn accelerator_to_shortcut(accelerator: &str) -> Result<Shortcut, String> {
    accelerator
        .parse::<Shortcut>()
        .map_err(|error| format!("快捷键格式非法（{accelerator}）: {error}"))
}

/// 注册一个全局快捷键；按下时 emit `weknoraq://shortcut`，payload 为加速键字符串。
#[tauri::command]
pub fn register_shortcut(app: AppHandle, accelerator: String) -> Result<bool, String> {
    #[cfg(desktop)]
    {
        let shortcut = accelerator_to_shortcut(&accelerator)?;
        app.global_shortcut()
            .register(shortcut)
            .map_err(|error| format!("注册快捷键失败: {error}"))?;
        let _ = &app;
        return Ok(true);
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, accelerator);
        Err(MOBILE_UNSUPPORTED.into())
    }
}

/// 注销全局快捷键（应用退出或用户在设置里关闭时调用）。
#[tauri::command]
pub fn unregister_shortcut(app: AppHandle, accelerator: String) -> Result<bool, String> {
    #[cfg(desktop)]
    {
        let shortcut = accelerator_to_shortcut(&accelerator)?;
        app.global_shortcut()
            .unregister(shortcut)
            .map_err(|error| format!("注销快捷键失败: {error}"))?;
        let _ = &app;
        return Ok(true);
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, accelerator);
        Err(MOBILE_UNSUPPORTED.into())
    }
}

/// 开始监听目录（递归）。变化以 `weknoraq://folder-changed` 事件推送。
#[tauri::command]
pub fn watch_folder_start(
    app: AppHandle,
    state: State<'_, WatchRegistry>,
    id: String,
    path: String,
) -> Result<(), String> {
    let target = PathBuf::from(&path);
    if !target.is_dir() {
        return Err(format!("目标目录不存在或不是目录: {path}"));
    }

    let handle = app.clone();
    let mut watcher = notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
        let Ok(event) = result else { return };
        let paths: Vec<String> = event
            .paths
            .iter()
            .map(|item| item.to_string_lossy().to_string())
            .collect();
        let _ = handle.emit(
            FOLDER_EVENT,
            serde_json::json!({
                "kind": format!("{:?}", event.kind),
                "paths": paths,
            }),
        );
    })
    .map_err(|error| format!("创建目录监听失败: {error}"))?;

    watcher
        .watch(&target, RecursiveMode::Recursive)
        .map_err(|error| format!("监听目录失败: {error}"))?;

    let mut guard = state
        .watchers
        .lock()
        .map_err(|error| format!("监听表锁失败: {error}"))?;
    guard.insert(id, watcher);
    Ok(())
}

/// 停止监听；`id` 与启动时一致。
#[tauri::command]
pub fn watch_folder_stop(state: State<'_, WatchRegistry>, id: String) -> Result<(), String> {
    let mut guard = state
        .watchers
        .lock()
        .map_err(|error| format!("监听表锁失败: {error}"))?;
    guard.remove(&id);
    Ok(())
}

/// 打开（或聚焦）一个独立原生窗口。
///
/// `route` 是前端 hash 路由（例如 `#/chat`），多窗口共用同一份产物，
/// 因此不需要为每个窗口单独打包。
#[tauri::command]
pub async fn open_window(
    app: AppHandle,
    label: String,
    title: String,
    route: String,
    width: Option<f64>,
    height: Option<f64>,
) -> Result<String, String> {
    #[cfg(desktop)]
    {
        if let Some(existing) = app.get_webview_window(&label) {
            let _ = existing.show();
            let _ = existing.unminimize();
            let _ = existing.set_focus();
            return Ok(label);
        }

        WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(route.into()))
            .title(title)
            .inner_size(width.unwrap_or(1100.0), height.unwrap_or(760.0))
            .min_inner_size(480.0, 400.0)
            .build()
            .map_err(|error| format!("创建窗口失败: {error}"))?;

        return Ok(label);
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, title, route, width, height);
        Err(format!("{MOBILE_UNSUPPORTED}（{label}）"))
    }
}

/// 打开 / 关闭快捷问答浮窗（无边框、置顶、不进任务栏）。
#[tauri::command]
pub fn toggle_quick_ask(app: AppHandle) -> Result<bool, String> {
    #[cfg(desktop)]
    {
        if let Some(existing) = app.get_webview_window(QUICK_ASK_LABEL) {
            let visible = existing.is_visible().unwrap_or(false);
            let focused = existing.is_focused().unwrap_or(false);
            if visible && focused {
                let _ = existing.hide();
                return Ok(false);
            }
            let _ = existing.show();
            let _ = existing.set_focus();
            return Ok(true);
        }

        WebviewWindowBuilder::new(
            &app,
            QUICK_ASK_LABEL,
            WebviewUrl::App("index.html#/quick".into()),
        )
        .title("快速提问")
        .inner_size(460.0, 190.0)
        .resizable(true)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .build()
        .map_err(|error| format!("创建浮窗失败: {error}"))?;

        Ok(true)
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
        Err(MOBILE_UNSUPPORTED.into())
    }
}

/// 读取系统剪贴板文本（采集入口）。
#[tauri::command]
pub fn clipboard_read(app: AppHandle) -> Result<String, String> {
    app.clipboard()
        .read_text()
        .map_err(|error| format!("读取剪贴板失败: {error}"))
}

/// 写入系统剪贴板（分享兜底）。
#[tauri::command]
pub fn clipboard_write(app: AppHandle, text: String) -> Result<(), String> {
    app.clipboard()
        .write_text(text)
        .map_err(|error| format!("写入剪贴板失败: {error}"))
}

/// 调系统截图工具做区域截图，返回 PNG 字节。
///
/// 桌面端不引入 Rust 截屏 crate：跨平台依赖重、Linux 还要分 X11/Wayland；
/// 直接用各平台系统工具，缺失时返回明确错误由前端提示。移动端用系统相册/截图，
/// 不在这里实现。
#[tauri::command]
pub fn capture_screenshot() -> Result<Vec<u8>, String> {
    #[cfg(desktop)]
    {
        let dir = std::env::temp_dir().join("weknoraq");
        std::fs::create_dir_all(&dir).map_err(|error| format!("创建临时目录失败: {error}"))?;
        let target = dir.join(format!("shot-{}.png", std::process::id()));

        #[cfg(target_os = "macos")]
        let status = std::process::Command::new("screencapture")
            .args(["-i", "-x", &target.to_string_lossy()])
            .status();

        #[cfg(target_os = "windows")]
        let status = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; \
                 $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; \
                 $bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height; \
                 $g=[System.Drawing.Graphics]::FromImage($bmp); \
                 $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); \
                 $bmp.Save($env:TEMP + '\\weknoraq-shot.png')",
            ])
            .status();

        #[cfg(all(unix, not(target_os = "macos")))]
        let status = std::process::Command::new("gnome-screenshot")
            .args(["-a", "-f", &target.to_string_lossy()])
            .status();

        let status = status.map_err(|error| format!("调用系统截图工具失败: {error}"))?;
        if !status.success() {
            return Err("截图被取消或系统缺少截图工具".into());
        }

        #[cfg(target_os = "windows")]
        let target = std::env::temp_dir().join("weknoraq-shot.png");

        let metadata =
            std::fs::metadata(&target).map_err(|error| format!("读取截图失败: {error}"))?;
        if metadata.len() > MAX_SCREENSHOT_BYTES {
            return Err("截图超过 32MB 上限".into());
        }
        return std::fs::read(&target).map_err(|error| format!("读取截图失败: {error}"));
    }
    #[cfg(not(desktop))]
    {
        Err(MOBILE_UNSUPPORTED.into())
    }
}

/// 托盘菜单：显示主窗口 / 快捷提问 / 退出。由 lib.rs 在 setup 阶段构建。
#[cfg(desktop)]
pub fn build_tray(app: &AppHandle) -> Result<(), String> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::TrayIconBuilder;

    let show = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)
        .map_err(|error| error.to_string())?;
    let quick = MenuItem::with_id(app, "quick", "快速提问", true, None::<&str>)
        .map_err(|error| error.to_string())?;
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)
        .map_err(|error| error.to_string())?;
    let menu = Menu::with_items(app, &[&show, &quick, &quit]).map_err(|error| error.to_string())?;

    let mut builder = TrayIconBuilder::with_id("weknoraq-tray")
        .tooltip("WeKnoraQ")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "show" => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
            }
            "quick" => {
                let _ = toggle_quick_ask(app.clone());
            }
            "quit" => app.exit(0),
            _ => {}
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder
        .build(app)
        .map(|_| ())
        .map_err(|error| error.to_string())
}

/// 移动端没有托盘，保留同名函数让调用处无需 cfg 分支。
#[cfg(not(desktop))]
pub fn build_tray(_app: &AppHandle) -> Result<(), String> {
    Ok(())
}

/// 浮窗失焦自动隐藏：避免它长期挡在其它应用前面。
pub fn handle_window_event(window: &tauri::Window, event: &WindowEvent) {
    #[cfg(desktop)]
    {
        if window.label() != QUICK_ASK_LABEL {
            return;
        }
        if matches!(
            event,
            WindowEvent::Focused(false) | WindowEvent::CloseRequested { .. }
        ) {
            let _ = window.hide();
        }
    }
    #[cfg(not(desktop))]
    {
        let _ = (window, event);
    }
}

#[cfg(all(test, desktop))]
mod tests {
    use super::{accelerator_to_shortcut, QUICK_ASK_ACCELERATOR};

    #[test]
    fn rejects_garbage_accelerator() {
        assert!(accelerator_to_shortcut("not a shortcut").is_err());
    }

    #[test]
    fn accepts_common_accelerator() {
        assert!(accelerator_to_shortcut("CommandOrControl+Shift+K").is_ok());
    }

    #[test]
    fn quick_ask_default_is_parseable() {
        assert!(accelerator_to_shortcut(QUICK_ASK_ACCELERATOR).is_ok());
    }
}
