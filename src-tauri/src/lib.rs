//! Tauri 宿主入口。
//!
//! 平台差异全部收敛到这里 + commands.rs：
//! - 桌面端（Windows/macOS/鸿蒙 PC）：加载官方 Web 前端产物，保留完整功能；
//! - 移动端（Android/iOS/鸿蒙手机）：加载本仓库的 mobile 产物，单列布局。

pub mod commands;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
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
        ])
        .setup(|app| {
            // 首次启动时确保应用数据目录存在，避免 secure_* / store_* 首写失败。
            if let Ok(dir) = app.path().app_data_dir() {
                let _ = std::fs::create_dir_all(&dir);
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running WeKnoraQ");
}
