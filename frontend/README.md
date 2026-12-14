# frontend/ —— 上游 WeKnora Web 前端

本目录在完整工程中是 **上游 Web 前端的同步目录**，用于支撑桌面端的“完整对齐 Web”目标。

## 为什么这里没有源码

WeKnoraQ 的原则是 **Upstream Friendly**：不重写官方前端，避免每次上游发版都产生大量合并冲突。
因此 `frontend/` 通过同步脚本从上游拉取，而不是复制一份进来长期分叉。

## 同步方式

```bash
# 一次性把上游前端同步到 frontend/（保留本 README）
git remote add upstream https://github.com/Tencent/WeKnora.git 2>/dev/null || true
git fetch upstream --depth=1
git checkout upstream/main -- frontend
```

或者使用稀疏检出，只取 `frontend/` 目录：

```bash
git clone --filter=blob:none --sparse https://github.com/Tencent/WeKnora.git /tmp/weknora
cd /tmp/weknora && git sparse-checkout set frontend
rsync -a --delete /tmp/weknora/frontend/ <本仓库>/frontend/ --exclude README.md
```

## 桌面端构建

桌面端 Tauri 配置（`src-tauri/tauri.desktop.conf.json`）指向 `../frontend/dist`：

```bash
pnpm -C frontend install
pnpm -C frontend build          # 产出 frontend/dist
pnpm exec tauri build --config src-tauri/tauri.desktop.conf.json
```

未同步 `frontend/` 时，`scripts/build-matrix.sh desktop <platform>` 会以退出码 3 明确失败，
而不是产出一个空白壳。

## 与共享包的接线点

同步进来的上游前端只需要做两处最小改动（详见 `docs/desktop-parity.md`）：

1. `getApiBaseUrl()` 改为从 `@weknoraq/api-client` 的实例注册表取当前实例地址；
2. 原生能力调用从 `wailsjs` 直接调用改为 `@weknoraq/platform` 的适配器端口。

两处改动都保持在适配层，不进入业务组件。
