//! 桌面端增强能力：全局快捷键与文件夹监听。
//!
//! 与 commands.rs 的分工：
//! - commands.rs 负责“前端直接调用的数据/窗口能力”；
//! - 这里负责“事件型能力”——注册后由原生侧主动 emit，前端通过 listen 订阅。
//!
//! 事件名统一带 `weknoraq://` 前缀，避免与插件自身事件冲突。

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

pub const SHORTCUT_EVENT: &str = "weknoraq://shortcut";
pub const FOLDER_EVENT: &str = "weknoraq://folder-changed";

/// 文件夹监听登记表：key 由前端指定，便于多目录并存与精确停止。
#[derive(Default)]
pub struct WatchRegistry {
    watchers: Mutex<HashMap<String, RecommendedWatcher>>,
}

fn accelerator_to_shortcut(accelerator: &str) -> Result<Shortcut, String> {
    accelerator
        .parse::<Shortcut>()
        .map_err(|error| format!("快捷键格式非法（{accelerator}）: {error}"))
}

/// 注册一个全局快捷键；按下时 emit `weknoraq://shortcut`，payload 为加速键字符串。
#[tauri::command]
pub fn register_shortcut(app: AppHandle, accelerator: String) -> Result<bool, String> {
    let shortcut = accelerator_to_shortcut(&accelerator)?;
    app.global_shortcut()
        .register(shortcut)
        .map_err(|error| format!("注册快捷键失败: {error}"))?;
    Ok(true)
}

/// 注销全局快捷键（应用退出或用户在设置里关闭时调用）。
#[tauri::command]
pub fn unregister_shortcut(app: AppHandle, accelerator: String) -> Result<bool, String> {
    let shortcut = accelerator_to_shortcut(&accelerator)?;
    app.global_shortcut()
        .unregister(shortcut)
        .map_err(|error| format!("注销快捷键失败: {error}"))?;
    Ok(true)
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

/// 托盘菜单：显示主窗口 / 退出。由 lib.rs 在 setup 阶段构建。
pub fn build_tray(app: &AppHandle) -> Result<(), String> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::TrayIconBuilder;

    let show = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)
        .map_err(|error| error.to_string())?;
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)
        .map_err(|error| error.to_string())?;
    let menu = Menu::with_items(app, &[&show, &quit]).map_err(|error| error.to_string())?;

    let mut builder = TrayIconBuilder::with_id("weknoraq-tray")
        .tooltip("WeKnoraQ")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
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

#[cfg(test)]
mod tests {
    use super::accelerator_to_shortcut;

    #[test]
    fn rejects_garbage_accelerator() {
        assert!(accelerator_to_shortcut("not a shortcut").is_err());
    }

    #[test]
    fn accepts_common_accelerator() {
        assert!(accelerator_to_shortcut("CommandOrControl+Shift+K").is_ok());
    }
}
