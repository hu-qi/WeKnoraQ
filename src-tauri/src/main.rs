// Windows 下隐藏控制台窗口；其它平台 entry 直接转发到 lib::run。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    weknoraq_lib::run()
}
