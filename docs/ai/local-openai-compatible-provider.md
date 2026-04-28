# Local OpenAI-Compatible Multimodal Provider

This document describes the local development entry for testing Gemini-style multimodal analysis through an OpenAI-compatible `/v1/chat/completions` proxy.

## Purpose

This provider is for development testing only. It lets the backend call a local Copilot/Gemini Flash proxy without putting any API Key in browser code. The provider still follows `docs/ai/grounded-evidence-policy.md`: image and OCR content are only待核对材料, model output must be JSON, and results must pass `validateMultimodalResult`.

## Local Setup

1. Start the local proxy:

```powershell
E:\gcli2api\copilot\START_GEMINI_FLASH_API.cmd
```

2. Configure the project process:

```powershell
$env:MULTIMODAL_PROVIDER="openai_compatible"
$env:OPENAI_COMPATIBLE_BASE_URL="http://127.0.0.1:4142/v1"
$env:OPENAI_COMPATIBLE_API_KEY="anything"
$env:OPENAI_COMPATIBLE_MODEL="gemini-3-flash-preview"
npm.cmd run dev
```

3. Call the backend API:

```text
POST /api/multimodal/analyze-image
```

Request body uses base64 image input; the browser never receives `OPENAI_COMPATIBLE_API_KEY`.

4. Run diagnostics before treating the proxy as image-capable:

```text
POST /api/multimodal/diagnostics
```

The diagnostics endpoint checks `/models`, sends a short text chat request, and then probes the current `image_url` payload. It may report:

```json
{
  "text_chat": "ok",
  "image_input": "unsupported",
  "image_error_code": "image_payload_unsupported"
}
```

## Current Capability Boundary

Local verification has shown that text chat can be available through the Copilot proxy. A minimal text completion may return `COPILOT_PROXY_OK`. 当前 Copilot 代理文本 chat 可用时，diagnostics 会显示 `text_chat: "ok"`。

However, OpenAI-style image input is not guaranteed to be supported by this proxy. 当前 OpenAI `image_url` 请求体可能不被该代理支持。The current project sends image data with an `image_url` part:

```json
{
  "type": "image_url",
  "image_url": {
    "url": "data:image/png;base64,..."
  }
}
```

Some local proxies reject that request shape with `400 invalid_request_body`. When this happens, the backend reports `image_payload_unsupported`. This is not a successful multimodal image analysis.

Until the image payload format is separately verified, do not claim that image multimodal analysis is available through this local proxy. Future image support may require adapting to the proxy's supported format or switching to the official Gemini API.

未验证图片 payload 前，不得声明图片多模态可用。

## Configuration Notes

- `MULTIMODAL_PROVIDER=openai_compatible`
- `OPENAI_COMPATIBLE_BASE_URL=http://127.0.0.1:4142/v1`
- `OPENAI_COMPATIBLE_API_KEY=anything`
- `OPENAI_COMPATIBLE_MODEL=gemini-3-flash-preview`
- Later testing may switch `OPENAI_COMPATIBLE_MODEL` to `gemini-3.1-pro-preview`.
- Remote base URLs are rejected by default. Set `OPENAI_COMPATIBLE_ALLOW_REMOTE=true` only for an explicitly reviewed development endpoint.

## Safety Rules

- Do not write real keys into frontend code, docs screenshots, runtime store, or run logs.
- Do not hardcode `E:\gcli2api\copilot` or proxy-specific details in business logic.
- Do not bypass `validateMultimodalResult`.
- Do not treat image analysis as a truth judgment.
- Do not store base64 original images in run logs.

## Text LLM Slicing Through The Same Proxy

The OpenAI-compatible proxy can also be used for text article slicing:

```powershell
$env:LLM_PROVIDER="openai_compatible"
$env:OPENAI_COMPATIBLE_BASE_URL="http://127.0.0.1:4142/v1"
$env:OPENAI_COMPATIBLE_API_KEY="anything"
$env:OPENAI_COMPATIBLE_MODEL="gemini-3-flash-preview"
npm.cmd run dev
```

Use:

```text
POST /api/slice
GET  /api/llm/config
GET  /api/llm-runs
```

This path is text-only. It is intended for the core authoritative article workflow: URL/imported source material -> structured AI slice draft -> human review. The model output must be valid JSON and must pass `validateSliceResult`. Invalid JSON or schema-invalid output is returned as an error and must not be merged into a case.

Text chat availability does not mean image input is available. Image multimodal analysis still depends on the separate `image_url` payload support described above; when the proxy rejects that payload, the backend must report `image_payload_unsupported` rather than pretending that image analysis succeeded.

Safety rules for text slicing:

- Do not write real keys into frontend code, runtime store, run logs, or screenshots.
- Do not treat `/api/slice` output as a final truth judgment.
- Do not bypass `validateSliceResult`.
- Do not merge invalid JSON or schema-invalid output into a case.
- Do not let the model overwrite source URL, source name, published time, or human-review state.
