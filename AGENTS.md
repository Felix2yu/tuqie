# AGENTS.md

面向 AI 代理的项目约定。跨仓库契约以 `Felix2yu/.github` 为准，HTTP 规范见
[`docs/api-contract.md`](https://github.com/Felix2yu/.github/blob/main/docs/api-contract.md)。

## 项目概览

图切（tuqie）把拼成长图的截图拆回独立照片：自动识别分割线、手动增删与拖动、
导出 ZIP 或逐张保存。Go 1.27 单二进制（标准库 `net/http`，无数据库、无外部服务），
前端 Svelte 5（SvelteKit 3 + adapter-static）+ Tailwind v4，产物 `//go:embed all:dist` 内嵌。

## 目录

- `cmd/tuqie/`：唯一 main 包
- `internal/server/`：HTTP 层、口令守卫与上传限流（`writeJSON` / `writeErr`）
- `internal/detect/`：分割线识别；`internal/split/`：切图与编码；`internal/axis/`：方向判定
- `internal/store/`：临时文件与过期清理；`internal/exif/`：拍摄时间读取
- `web/`：Svelte 前端工程；`scripts/build.sh`：唯一构建实现

## 命令

```bash
make build / dev / test / lint / lint-strict / fmt / docker / clean
```

前端一律用 pnpm，禁止生成 `package-lock.json` / `yarn.lock` / `bun.lockb`。
工具链版本只有单一来源：Node 读 `.nvmrc`，pnpm 读 `web/package.json` 的 `packageManager`。

## HTTP 契约

- 提供免鉴权 `GET /healthz`（同时保留 `/api/health` 别名，返回 `{"ok":true,"maxUpload":...}`）
- 配置口令时除健康检查外都走 HTTP Basic 校验；上传限流按客户端地址计
- 错误体统一 `{"error":"中文文案"}`；5xx 不泄露 `err.Error()` / 路径，原文只进日志
- 配置优先级 `flag > env > 配置 > 默认`；环境变量前缀 `TUQIE_`
- 导出的 zip 条目名必须经过前缀清洗，禁止出现 `../` 等路径穿越

## 改动后自查

1. `gofmt -l ./cmd ./internal` 无输出
2. `go vet ./...`
3. `go test ./...`
4. `cd web && pnpm run typecheck && pnpm run build`
5. `make lint`

## 不要做

- 不要引入 chi / gin / echo；标准库 `http.ServeMux` 方法路由够用
- 不要把 `err.Error()` 拼进 5xx 响应
- 不要让上传 / 导出绕过大小上限与路径清洗
