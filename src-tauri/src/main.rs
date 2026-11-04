// Hides the console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    nvidia_workaround();
    notetome_lib::run()
}

/// WebKitGTK draws a blank window with NVIDIA's proprietary driver on
/// Wayland. Through XWayland, without the DMA-BUF renderer, it draws fine.
/// Settings the user made themselves are left alone.
#[cfg(target_os = "linux")]
fn nvidia_workaround() {
    use std::env;
    if !std::path::Path::new("/proc/driver/nvidia").exists() {
        return;
    }
    if env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
    if env::var_os("GDK_BACKEND").is_none() && env::var_os("DISPLAY").is_some() {
        env::set_var("GDK_BACKEND", "x11");
    }
}
