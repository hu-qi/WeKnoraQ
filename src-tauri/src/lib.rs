//! Tauri 宿主入口。
//!
//! 平台差异全部收敛到这里 + commands.rs + enhancements.rs：
//! - 桌面端（Windows/macOS/鸿蒙 PC）：加载官方 Web 前端产物，保留完整功能；
//! - 移动端（Android/iOS/鸿蒙手机）：加载本仓库的 mobile 产物，单列布局。

pub mod commands;
pub mod enhancements;

use tauri::{Emitter, Manager};

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    // 只在按下时通知，避免松开事件造成双触发。
                    if event.state() == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                        let _ = app.emit(enhancements::SHORTCUT_EVENT, shortcut.to_string());
                    }
                })
                .build(),
        )
        .manage(enhancements::WatchRegistry::default())
        .invoke_handler(tauri::generate_handler![
            commands::read_file,
            commands::save_file,
            commands::open_external,
            commands::secure_get,
            commands::secure_set,
            commands::secure_delete,
            commands::notify,
            commands::share,
            commands::set_theme,
            commands::window_state,
            commands::window_minimize,
            commands::window_toggle_maximize,
            commands::window_close,
            commands::store_get,
            commands::store_set,
            enhancements::register_shortcut,
            enhancements::unregister_shortcut,
            enhancements::watch_folder_start,
            enhancements::watch_folder_stop,
        ])
        .setup(|app| {
            // 首次启动时确保应用数据目录存在，避免 secure_* / store_* 首写失败。
            if let Ok(dir) = app.path().app_data_dir() {
                let _ = std::fs::create_dir_all(&dir);
            }
            // 托盘属于增强能力：初始化失败（例如 Linux 缺少 appindicator）不应拖垮主窗口。
            if let Err(error) = enhancements::build_tray(app.handle()) {
                eprintln!("托盘初始化失败（功能降级）: {error}");
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running WeKnoraQ");
}
