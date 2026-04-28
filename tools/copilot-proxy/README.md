# 本地 Copilot / Gemini Flash 代理 Wrapper

这个目录只保存“项目内启动包装器”和使用说明，不保存 Copilot 代理本体，不保存 token、账号或密钥。

实际代理目录仍然是：

```text
E:\gcli2api\copilot
```

当前项目通过 OpenAI-compatible HTTP 接口调用它：

```text
http://127.0.0.1:4142/v1
```

## 启动代理

在项目根目录运行：

```powershell
.\tools\copilot-proxy\START_LOCAL_PROXY.cmd
```

也可以直接双击：

```text
tools\copilot-proxy\START_LOCAL_PROXY.cmd
```

## 启动整个项目

更推荐使用项目根目录的一键脚本：

```powershell
.\START_ALL.cmd
```

它会：

1. 启动本地 Copilot / Gemini Flash 代理。
2. 设置项目的 OpenAI-compatible LLM 环境变量。
3. 启动 `npm.cmd run dev`。
4. 打开 `http://localhost:4173`。

## 为什么不把代理本体放进项目

- 代理目录可能包含账号、token 或本地专用配置。
- 项目只需要 OpenAI-compatible base URL，不应该绑定某个私人代理实现。
- 后续可以把 base URL 换成官方 OpenAI、官方 Gemini 或其他本地兼容服务。
