//! Tauri 宿主入口。
//!
//! 平台差异全部收敛到这里 + commands.rs + enhancements.rs：
//! - 桌面端（Windows/macOS/鸿蒙 PC）：加载官方 Web 前端产物，保留完整功能；
//! - 移动端（Android/iOS/鸿蒙手机）：加载本仓库的 mobile 产物，单列布局。
//!
//! 桌面专属能力（托盘、全局快捷键）用 `#[cfg(desktop)]` 隔离：移动端没有这些概念，
//! 若不加条件编译，`cargo build --target aarch64-linux-android` 会直接编译失败
//! （`tarir::menu`/`tray`/`global_shortcut` 在移动端不存在）。

pub mod commands;
pub mod enhancements;

use tauri::Manager;

#[cfg(desktop)]
use tauri::Emitter;
#[cfg(desktop)]
use tauri_plugin_global_shortcut::Shortcut;

/// 应用入口。
///
/// `#[cfg_attr(mobile, tauri::mobile_entry_point)]` 是移动端的硬要求：
/// 没有它，`libweknoraq_lib.so` 不会导出 `tauri` 运行时需要的入口符号，
/// Android 构建会在 `rustBuildArm64Release` 阶段报
/// “does not include required runtime symbols”。
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // 快捷提问的默认加速键在原生侧直接处理，浮窗不必等前端加载完才能唤起。
    #[cfg(desktop)]
    let quick_ask: Option<Shortcut> = enhancements::QUICK_ASK_ACCELERATOR.parse().ok();

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init());

    #[cfg(desktop)]
    let builder = builder.plugin(
        tauri_plugin_global_shortcut::Builder::new()
            .with_handler(move |app, shortcut, event| {
                // 只在按下时通知，避免松开事件造成双触发。
                if event.state() != tauri_plugin_global_shortcut::ShortcutState::Pressed {
                    return;
                }
                if quick_ask.is_some_and(|expected| expected == *shortcut) {
                    let _ = enhancements::toggle_quick_ask(app.clone());
                    return;
                }
                let _ = app.emit(enhancements::SHORTCUT_EVENT, shortcut.to_string());
            })
            .build(),
    );

    builder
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
            enhancements::open_window,
            enhancements::toggle_quick_ask,
            enhancements::clipboard_read,
            enhancements::clipboard_write,
            enhancements::capture_screenshot,
        ])
        .on_window_event(|window, event| enhancements::handle_window_event(window, event))
        .setup(|app| {
            // 首次启动时确保应用数据目录存在，避免 secure_* / store_* 首写失败。
            if let Ok(dir) = app.path().app_data_dir() {
                let _ = std::fs::create_dir_all(&dir);
            }
            // 托盘属于增强能力：初始化失败（例如 Linux 缺少 appindicator）不应拖垮主窗口。
            if let Err(error) = enhancements::build_tray(app.handle()) {
                eprintln!("托盘初始化失败（功能降级）: {error}");
            }
            // 注册快捷提问默认键；被其它应用占用时只告警。
            #[cfg(desktop)]
            if let Err(error) = enhancements::register_shortcut(
                app.handle().clone(),
                enhancements::QUICK_ASK_ACCELERATOR.to_string(),
            ) {
                eprintln!("快捷提问快捷键注册失败（功能降级）: {error}");
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running WeKnoraQ");
}
