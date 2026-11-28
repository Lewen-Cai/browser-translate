# Self-hosted models

[← Documentation](./README.md)

To have an AI agent on the server do the setup, copy this to it:

```text
Set up the OpenAI-compatible LLM server on this machine for the BrowserTranslate browser extension.
Read and follow https://raw.githubusercontent.com/Lewen-Cai/browser-translate/main/readmes/develop/self-hosting.md
When done, run the curl checks in that guide and tell me the base URL, the model IDs, and the API key if you set one.
```

The **Local model** provider works with any server that speaks the OpenAI chat-completions API, whether it runs on this computer or on another machine on your network. This page lists what the server has to accept and how to set that up on the common servers.

The rest of this page is written to be followed by a person or by that agent.

## What the extension needs

1. **The OpenAI-compatible API**: `GET {base}/models` and `POST {base}/chat/completions` with `stream: true` (server-sent events). The base URL usually ends in `/v1`.
2. **Reachability**: the server must listen on an address the browser's machine can reach. Most servers listen on `127.0.0.1` only by default, which is enough when the browser runs on the same machine. For another machine, bind to `0.0.0.0` or the LAN address and open the port in the firewall.
3. **The extension's origin must not be refused.** Requests come from the extension's background and carry `Origin: chrome-extension://<id>` (Chrome, Edge) or `Origin: moz-extension://<uuid>` (Firefox). The `<id>` is shown on `chrome://extensions` or `edge://extensions` with **Developer mode** on; the `<uuid>` is the **Internal UUID** on Firefox's `about:debugging#/runtime/this-firefox`. Most servers accept any origin, and a server that needs one listed usually takes a wildcard such as `chrome-extension://*`, so the exact value is seldom needed. Some servers refuse an origin they do not know with 403; Ollama is the common case. The server does not need to send CORS headers: the extension has access to every site, which it needs to translate pages, and the browser does not apply CORS to its requests.
4. **An API key, optionally.** If the server checks one, enter it in the **API Key** field. It is sent as `Authorization: Bearer <key>`, the only header besides `Content-Type`. Leave the field empty for a server without a key.

If you restricted the extension's site access (Chrome or Edge: the extension's **Details → Site access**; Firefox: the add-on's **Permissions**), allow it for the server's address. Without it, the browser does apply CORS, and the server must then also send `Access-Control-Allow-Origin` and allow the `authorization` and `content-type` headers.

## Setting it up with an AI agent

Give the agent on the server the instruction at the top of this page. An agent following this page should:

1. Identify the server software and how it is started (command line, service unit, launchd job, desktop app).
2. Make it reachable from the browser's machine (requirement 2).
3. Make sure it does not refuse the extension's origin (requirement 3), using the settings for that server below.
4. If the user wants a key and the server supports one, enable it.
5. Restart the server and run the checks in [Verifying with curl](#verifying-with-curl).
6. Report the base URL, the model IDs from `/v1/models` and the key, so the user can enter them in the extension.

## Verifying with curl

Replace the base URL, origin and key with your own; run it from the browser's machine.

```bash
BASE=http://192.168.1.20:8080/v1
ORIGIN=chrome-extension://abcdefghijklmnopabcdefghijklmnop

# The model list. With a key configured, expect 401 without it and 200 with it.
curl -i "$BASE/models"
curl -i "$BASE/models" -H "Authorization: Bearer $KEY"

# A request the way the extension sends it, Origin included. Expect 200 and a
# stream of "data:" lines; a 403 means the server refuses the origin.
curl -i "$BASE/chat/completions" -H "Origin: $ORIGIN" \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"model":"<model-id>","messages":[{"role":"user","content":"Hello"}],"stream":true}'
```

Drop the `Authorization` lines for a server without a key.

## Common servers

Default addresses are those of current versions; the extension takes whatever address you give it.

| Server | Default base URL | API key | Extension's origin |
|---|---|---|---|
| [Ollama](#ollama) | `http://127.0.0.1:11434/v1` | not supported | refused until allowed (`OLLAMA_ORIGINS`) |
| [LM Studio](#lm-studio) | `http://127.0.0.1:1234/v1` | optional (0.4.0+) | accepted |
| [llama.cpp](#llamacpp-llama-server) | `http://127.0.0.1:9931/v1` (8080 before late 2026) | optional | accepted by default |
| [vLLM](#vllm) | `http://<host>:8000/v1` | optional | accepted |
| [mlx-lm](#mlx-lm) (macOS) | `http://127.0.0.1:8080/v1` | not supported | accepted |

Any other OpenAI-compatible server works too, once it meets the requirements in [What the extension needs](#what-the-extension-needs).

### Ollama

- Network: Ollama listens on `127.0.0.1:11434`. Set `OLLAMA_HOST=0.0.0.0:11434` to reach it from another machine.
- Origin: Ollama answers 403 to origins it does not know, and extensions are not among them by default. Set `OLLAMA_ORIGINS=chrome-extension://*,moz-extension://*`.
- Setting the variables: on macOS, `launchctl setenv OLLAMA_ORIGINS "chrome-extension://*,moz-extension://*"` and restart the app; on Linux, add `Environment="OLLAMA_ORIGINS=chrome-extension://*,moz-extension://*"` to the systemd unit (`systemctl edit ollama.service`) and restart; on Windows, set them as user environment variables and restart Ollama.
- Key: Ollama has none. To require one, put a reverse proxy that checks the `Authorization` header in front of it.

### LM Studio

- In **Developer → Server Settings**, switch on **Serve on Local Network** for access from another machine. If requests are still refused, switch on **Enable CORS** as well.
- Key: LM Studio 0.4.0 and later can **Require Authentication**; create a token under **Manage Tokens** and enter it as the API key.

### llama.cpp (`llama-server`)

```bash
llama-server -m model.gguf --host 0.0.0.0 --port 8080 --api-key YOUR_KEY
```

- Port: builds from October 2026 default to 9931, older builds and the Docker images to 8080. Pass `--port` to be sure.
- Origin: with the default `--cors-origins *` every origin is accepted. Once `--cors-origins` names specific origins, any other origin gets 403, so add the extension's. Running with `--tools`, `--agent` or MCP options narrows it to `localhost`; pass `--cors-origins` explicitly then.
- Router mode (several models from one server): use the router's address.
- Key: `--api-key` (comma-separated for several), `--api-key-file`, or the `LLAMA_API_KEY` variable.

### vLLM

```bash
vllm serve MODEL --host 0.0.0.0 --api-key YOUR_KEY
```

- Key: `--api-key` or the `VLLM_API_KEY` variable.
- The model ID is the model path or `--served-model-name`.
- The same applies to vllm-metal on Apple Silicon.

### mlx-lm

```bash
mlx_lm.server --model mlx-community/MODEL --host 0.0.0.0 --port 8080
```

No key support. The model list shows the MLX models in the Hugging Face cache.

## When it does not work

- **Key rejected** (401 or 403): the server wants a key, or a different one. A 403 can also mean the server refuses the extension's origin; see requirement 3.
- **Offline** with a network error: the server is unreachable. Check the address, the port, what the server listens on and the firewall, with the curl checks above from the browser's machine.
- **Connected, but translation fails with 403**: the server refuses the extension's origin. The connection check sends no `Origin` header and so cannot see this; Ollama without `OLLAMA_ORIGINS` is the common case.
- **Connected, but translation fails with 401**: some servers, llama.cpp before August 2026 among them, do not check the key on the model list, so the connection check passes with a wrong key.
- **Slow answers from a reasoning model**: turn thinking off; see [Reasoning models](#reasoning-models).
- **Reasoning text in the translation**: the server returns the model's thinking as part of the answer; see [Reasoning models](#reasoning-models).

## Reasoning models

Models that think before answering (Qwen3, DeepSeek, GLM and others) are slow for translation, and the extension asks for thinking off by default. Pick your server under **Reasoning parameter** on the **Local model** page; each option names the servers that read its field. For a **Custom** endpoint that none of the listed fields fits, choose **Custom fields** and type the JSON object to add to every request.

| Server | Reasoning parameter |
|---|---|
| llama.cpp, vLLM, mlx-lm | `chat_template_kwargs` |
| Ollama, LM Studio | `reasoning_effort`, up to `high` (LM Studio 0.4.8 and later; it ignores `chat_template_kwargs`) |

`chat_template_kwargs` hands `enable_thinking` and `thinking` to the model's chat template. Models read one or the other: `enable_thinking` for Qwen3 and Qwen3.5, GLM-4.5 and later, and Gemma 4; `thinking` for DeepSeek V3.1 and V3.2, and Kimi K2.5. Both are sent, and a template ignores the one it does not use. The levels above off all mean "on": there is no common field for how much to think.

Some models cannot turn thinking off at all, whatever is sent: gpt-oss, Qwen3 `-Thinking-2507`, Kimi K2-Thinking, MiniMax-M2, Magistral and Phi-4-reasoning. For a model that never thinks, such as a translation-only model, choose **Send nothing**.

Most servers return the thinking separately from the answer, and the extension ignores it. A server that does not (vLLM without `--reasoning-parser`, for one) puts it in the answer as a `<think>…</think>` block before the text; the extension drops a block like that at the start of an answer. It cannot tell thinking apart when the model leaves out the opening `<think>` tag, which some chat templates do. Starting the server with its reasoning parser (vLLM's `--reasoning-parser`, llama.cpp's default `--reasoning-format`) avoids both.
