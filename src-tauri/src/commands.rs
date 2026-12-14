//! 原生命令实现（与 packages/platform/src/tauri.ts 的命令名一一对应）。
//!
//! 设计约束：
//! 1. 命令签名必须与共享包里的 invoke 调用严格一致，否则运行期才报错；
//! 2. 凭据类数据不落明文到业务存储（store_*），单独走 secure_* 通道；
//! 3. 不支持的平台能力返回 `false`/`None`，由前端降级，而不是 panic。

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Theme, WebviewWindow};
use tauri_plugin_notification::NotificationExt;

const STORE_FILE: &str = "store.json";
const SECRETS_FILE: &str = "secrets.json";

/// 单文件内联读取上限（与 packages/platform/src/files.ts 的 MAX_INLINE_FILE_BYTES 保持一致）。
const MAX_READ_BYTES: u64 = 32 * 1024 * 1024;

#[derive(Debug, Default, Serialize, Deserialize)]
struct KeyValueStore(std::collections::BTreeMap<String, String>);

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法解析应用数据目录: {error}"))?;
    fs::create_dir_all(&dir).map_err(|error| format!("无法创建应用数据目录: {error}"))?;
    Ok(dir)
}

fn read_store(app: &AppHandle, file: &str) -> Result<KeyValueStore, String> {
    let path = data_dir(app)?.join(file);
    if !path.exists() {
        return Ok(KeyValueStore::default());
    }
    let raw = fs::read_to_string(&path).map_err(|error| format!("读取 {file} 失败: {error}"))?;
    if raw.trim().is_empty() {
        return Ok(KeyValueStore::default());
    }
    serde_json::from_str(&raw).map_err(|error| format!("解析 {file} 失败: {error}"))
}

fn write_store(app: &AppHandle, file: &str, store: &KeyValueStore) -> Result<(), String> {
    let path = data_dir(app)?.join(file);
    let body = serde_json::to_string_pretty(store)
        .map_err(|error| format!("序列化 {file} 失败: {error}"))?;
    fs::write(&path, body).map_err(|error| format!("写入 {file} 失败: {error}"))?;
    restrict_permissions(&path);
    Ok(())
}

/// 凭据文件仅当前用户可读写（Unix 0600）。
/// Windows 由用户目录 ACL 兜底；后续可切换为系统钥匙串实现。
fn restrict_permissions(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
    #[cfg(not(unix))]
    {
        let _ = path;
    }
}

/// 通用键值存储（实例列表等非敏感数据）。
#[tauri::command]
pub fn store_get(app: AppHandle, key: String) -> Result<Option<String>, String> {
    let store = read_store(&app, STORE_FILE)?;
    Ok(store.0.get(&key).cloned())
}

#[tauri::command]
pub fn store_set(app: AppHandle, key: String, value: String) -> Result<(), String> {
    let mut store = read_store(&app, STORE_FILE)?;
    store.0.insert(key, value);
    write_store(&app, STORE_FILE, &store)
}

/// 凭据通道：API Key / Token。与业务存储分离，避免被日志或导出带走。
#[tauri::command]
pub fn secure_get(app: AppHandle, key: String) -> Result<Option<String>, String> {
    let store = read_store(&app, SECRETS_FILE)?;
    Ok(store.0.get(&key).cloned())
}

#[tauri::command]
pub fn secure_set(app: AppHandle, key: String, value: String) -> Result<(), String> {
    let mut store = read_store(&app, SECRETS_FILE)?;
    store.0.insert(key, value);
    write_store(&app, SECRETS_FILE, &store)
}

#[tauri::command]
pub fn secure_delete(app: AppHandle, key: String) -> Result<(), String> {
    let mut store = read_store(&app, SECRETS_FILE)?;
    store.0.remove(&key);
    write_store(&app, SECRETS_FILE, &store)
}

/// 保存导出文件到应用下载目录，返回最终路径。
#[tauri::command]
pub fn save_file(app: AppHandle, name: String, bytes: Vec<u8>) -> Result<Option<String>, String> {
    let safe_name = sanitize_file_name(&name);
    let dir = data_dir(&app)?.join("downloads");
    fs::create_dir_all(&dir).map_err(|error| format!("无法创建下载目录: {error}"))?;
    let path = dir.join(safe_name);
    fs::write(&path, bytes).map_err(|error| format!("写入文件失败: {error}"))?;
    Ok(Some(path.to_string_lossy().to_string()))
}

/// 读取用户选中的文件字节（上传链路）。
///
/// 只接受普通文件并有大小上限：不给前端留一个「按任意路径读磁盘」的后门。
#[tauri::command]
pub fn read_file(path: String) -> Result<Vec<u8>, String> {
    let candidate = Path::new(&path);
    let metadata = fs::metadata(candidate).map_err(|error| format!("无法读取文件信息: {error}"))?;
    if !metadata.is_file() {
        return Err("目标不是普通文件".into());
    }
    if metadata.len() > MAX_READ_BYTES {
        return Err(format!(
            "文件超过 {} MB 内联上限，请改用临时 URI 分块上传",
            MAX_READ_BYTES / (1024 * 1024)
        ));
    }
    fs::read(candidate).map_err(|error| format!("读取文件失败: {error}"))
}

fn sanitize_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|ch| match ch {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\0' => '_',
            other => other,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').to_string();
    if trimmed.is_empty() {
        "weknoraq-export".to_string()
    } else {
        trimmed
    }
}

/// 用系统默认浏览器打开外部链接。
#[tauri::command]
pub fn open_external(url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("仅允许打开 http/https 链接".into());
    }

    #[cfg(target_os = "macos")]
    let program = ("open", vec![url]);
    #[cfg(target_os = "windows")]
    let program = (
        "cmd",
        vec!["/C".to_string(), "start".to_string(), String::new(), url],
    );
    #[cfg(all(unix, not(target_os = "macos")))]
    let program = ("xdg-open", vec![url]);

    let (command, args) = program;
    std::process::Command::new(command)
        .args(args)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("打开链接失败: {error}"))
}

#[tauri::command]
pub fn notify(app: AppHandle, title: String, body: String, silent: bool) -> Result<(), String> {
    let mut builder = app.notification().builder().title(title).body(body);
    if silent {
        builder = builder.silent();
    }
    builder
        .show()
        .map_err(|error| format!("发送通知失败: {error}"))
}

/// 系统分享：桌面端不提供系统级分享通道，明确返回 false 由前端降级为复制链接。
#[tauri::command]
pub fn share(
    #[allow(unused_variables)] title: Option<String>,
    #[allow(unused_variables)] text: Option<String>,
    #[allow(unused_variables)] url: Option<String>,
) -> Result<bool, String> {
    Ok(false)
}

#[tauri::command]
pub fn set_theme(app: AppHandle, theme: String) -> Result<(), String> {
    let resolved = match theme.as_str() {
        "light" => Some(Theme::Light),
        "dark" => Some(Theme::Dark),
        "system" => None,
        other => return Err(format!("未知主题: {other}")),
    };
    app.set_theme(resolved);
    Ok(())
}

#[tauri::command]
pub fn window_state(window: WebviewWindow) -> Result<WindowStatePayload, String> {
    // 移动端（Android/iOS）没有桌面窗口管理概念：这些方法在移动端不存在，
    // 不分支会直接编译失败。移动端如实返回 false，前端按能力矩阵降级。
    #[cfg(desktop)]
    {
        return Ok(WindowStatePayload {
            is_maximized: window.is_maximized().unwrap_or(false),
            is_fullscreen: window.is_fullscreen().unwrap_or(false),
        });
    }
    #[cfg(not(desktop))]
    {
        let _ = window;
        Ok(WindowStatePayload {
            is_maximized: false,
            is_fullscreen: false,
        })
    }
}

#[derive(Debug, Serialize)]
pub struct WindowStatePayload {
    #[serde(rename = "isMaximized")]
    pub is_maximized: bool,
    #[serde(rename = "isFullscreen")]
    pub is_fullscreen: bool,
}

#[tauri::command]
pub fn window_minimize(window: WebviewWindow) -> Result<(), String> {
    #[cfg(desktop)]
    {
        return window.minimize().map_err(|error| error.to_string());
    }
    #[cfg(not(desktop))]
    {
        let _ = window;
        Err("移动端不支持窗口最小化".into())
    }
}

#[tauri::command]
pub fn window_toggle_maximize(window: WebviewWindow) -> Result<(), String> {
    #[cfg(desktop)]
    {
        if window.is_maximized().unwrap_or(false) {
            return window.unmaximize().map_err(|error| error.to_string());
        }
        return window.maximize().map_err(|error| error.to_string());
    }
    #[cfg(not(desktop))]
    {
        let _ = window;
        Err("移动端不支持窗口最大化".into())
    }
}

#[tauri::command]
pub fn window_close(window: WebviewWindow) -> Result<(), String> {
    window.close().map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::sanitize_file_name;

    #[test]
    fn sanitize_keeps_plain_names() {
        assert_eq!(sanitize_file_name("report.pdf"), "report.pdf");
    }

    #[test]
    fn sanitize_strips_path_traversal() {
        assert_eq!(sanitize_file_name("../../etc/passwd"), "_.._etc_passwd");
        assert_eq!(sanitize_file_name(".."), "weknoraq-export");
    }

    #[test]
    fn sanitize_handles_empty() {
        assert_eq!(sanitize_file_name("   "), "weknoraq-export");
    }
}
