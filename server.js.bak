// Horus UI — ES Module server
// Compatible with "type": "module" in package.json

import { fileURLToPath } from "url";
import express from "express";
import fs from "fs";
import path from "path";
import { v4 as uuidv4 } from "uuid";
import multer from "multer";
import { exec, spawn } from "child_process";
import { promisify } from "util";
import bcrypt from "bcrypt";
import { SYSTEM_PROMPT } from "./config/system-prompt.js";

// ── PTY: conditional import — additive, enabled only when HORUS_ENABLE_PTY=1 ──
import { createRequire } from "module";
const _ptyRequire = createRequire(import.meta.url);
let nodePty = null;
if (process.env.HORUS_ENABLE_PTY === "1") {
  try {
    nodePty = _ptyRequire("node-pty");
    console.log("[pty] node-pty loaded");
  } catch (e) {
    console.warn("[pty] node-pty unavailable:", e.message);
  }
}
// ── END PTY import ─────────────────────────────────────────────────────────────

const execAsync = promisify(exec);

const app = express();
const PORT = 8080;

function basicAuthMiddleware() {
  const expectedUser = process.env.HORUS_AUTH_USER || "";
  const expectedHash = process.env.HORUS_AUTH_HASH || "";

  // If not configured, auth disabled (keeps your current behavior)
  if (!expectedUser || !expectedHash) {
    console.warn("[auth] HORUS_AUTH_USER/HORUS_AUTH_HASH not set — auth disabled");
    return (_req, _res, next) => next();
  }

  return async (req, res, next) => {
    try {
      const auth = req.headers.authorization || "";
      if (!auth.startsWith("Basic ")) {
        res.setHeader("WWW-Authenticate", 'Basic realm="Horus", charset="UTF-8"');
        return res.status(401).json({ error: "Auth required" });
      }

      const decoded = Buffer.from(auth.slice(6), "base64").toString("utf8");
      const i = decoded.indexOf(":");
      const user = i >= 0 ? decoded.slice(0, i) : "";
      const pass = i >= 0 ? decoded.slice(i + 1) : "";

      if (user !== expectedUser) {
        res.setHeader("WWW-Authenticate", 'Basic realm="Horus", charset="UTF-8"');
        return res.status(401).json({ error: "Invalid credentials" });
      }

      const ok = await bcrypt.compare(pass, expectedHash);
      if (!ok) {
        res.setHeader("WWW-Authenticate", 'Basic realm="Horus", charset="UTF-8"');
        return res.status(401).json({ error: "Invalid credentials" });
      }

      return next();
    } catch (e) {
      console.error("[auth] error:", e);
      return res.status(500).json({ error: "Auth error" });
    }
  };
}
const OLLAMA = "http://127.0.0.1:11434/api/chat";

app.use(express.json({ limit: "50mb" }));
app.use(basicAuthMiddleware());

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(express.static(path.join(__dirname, "public")));

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// =============================
// Models
// =============================

const MODELS = {
  FAST:   "llama3.1:8b",
  CODE:   "GLM-4.7-Flash:latest",
  REASON: "qwen2.5-coder:32b",
  VISION: "llava:34b"
};

let lockedModel = "auto";
function route(text, hasImage = false) {
  if (lockedModel !== "auto") return lockedModel;
  if (hasImage) return MODELS.VISION;
  if (
    /read|write|patch|server|code|file|bash|script|function|class|debug/i.test(
      text,
    )
  )
    return MODELS.CODE;
  if (
    /reason|analyze|analyse|explain|compare|evaluate|plan|think|summarize|pros|cons|decision|strategy|why|how/i.test(
      text,
    )
  )
    return MODELS.REASON;
  return MODELS.FAST;
}
// =============================
// Path helpers
// =============================

// Expand ~ to the actual home directory — Node's path.resolve does not do this
function expandPath(p) {
  if (typeof p === "string" && p.startsWith("~/")) {
    return path.join(process.env.HOME || "/root", p.slice(2));
  }
  return p;
}

// =============================
// Tools
// =============================
const TOOLS = {
  // Truncate large files so they don't blow the model's context window
read_file: ({ file_path, start_byte = 0, max_bytes = 32000 }) => {
  const content = fs.readFileSync(path.resolve(expandPath(file_path)), "utf8");
  const total = content.length;

  const start = Math.max(0, Math.min(Number(start_byte) || 0, total));
  const end = Math.max(start, Math.min(start + (Number(max_bytes) || 32000), total));

  const slice = content.slice(start, end);
  const truncated = end < total;

  return {
    success: true,
    file_path,
    total_chars: total,
    start_byte: start,
    end_byte: end,
    truncated,
    next_start_byte: truncated ? end : null,
    content: slice,
  };
},
  write_file: ({ file_path, content }) => {
    const resolved = path.resolve(expandPath(file_path));
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, content, "utf8");
    return { success: true, path: resolved };
  },
  list_dir: ({ dir }) => {
    const resolved = path.resolve(expandPath(dir || "."));
    const entries = fs.readdirSync(resolved, { withFileTypes: true });
    return entries.map((e) => ({
      name: e.name,
      type: e.isDirectory() ? "dir" : "file",
    }));
  },
  bash_command: async ({ command, timeout = 30000 }) => {
    try {
      const { stdout, stderr } = await execAsync(command, {
        timeout,
        maxBuffer: 1024 * 1024,
        shell: "/bin/bash",
      });
      return { success: true, stdout: stdout || "", stderr: stderr || "" };
    } catch (err) {
      return {
        success: false,
        error: err.message,
        stdout: err.stdout || "",
        stderr: err.stderr || "",
      };
    }
  },

  fetch_url: async ({ url }) => {
    try {
      const parsed = new URL(url);
      if (!["http:", "https:"].includes(parsed.protocol)) {
        return { success: false, error: "Only http/https URLs are allowed" };
      }
      const privateHost =
        /^(localhost|127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|::1$|0\.0\.0\.0)/i;
      if (privateHost.test(parsed.hostname)) {
        return {
          success: false,
          error: "Internal/private URLs are not allowed",
        };
      }
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      const text = await res.text();
      const cleaned = text
        .replace(/<[^>]+>/g, " ")
        .replace(/\s{2,}/g, " ")
        .trim();

      return { success: true, content: cleaned.slice(0, 8000) };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },
  search_files: async ({ pattern, dir = "." }) => {
    try {
      const { stdout } = await execAsync(
        `find ${JSON.stringify(path.resolve(expandPath(dir)))} -name ${JSON.stringify(pattern)} 2>/dev/null | head -50`,
        { timeout: 10000, shell: "/bin/bash" },
      );
      return { results: stdout.trim().split("\n").filter(Boolean) };
    } catch (err) {
      return { error: err.message, results: [] };
    }
  },

  file_exists: ({ file_path }) => {
    const resolved = path.resolve(expandPath(file_path));
    const exists = fs.existsSync(resolved);
    if (!exists) return { exists: false };
    const stat = fs.statSync(resolved);
    return { exists: true, size: stat.size, isDir: stat.isDirectory() };
  },
};

// Tool definitions sent to Ollama
const TOOL_DEFINITIONS = [
  {
  type: "function",
  function: {
    name: "read_file",
    description:
      "Read the contents of a file from disk. Use this to inspect code, configs, or any text file.",
    parameters: {
      type: "object",
      properties: {
        file_path: {
          type: "string",
          description: "Absolute or relative path to the file",
        },
        start_byte: {
          type: "integer",
          description:
            "Starting byte/character offset into the file (0-based). Use this to continue reading large files in chunks.",
        },
        max_bytes: {
          type: "integer",
          description:
            "Maximum bytes (characters) to read from the file (default 32000).",
        },
      },
      required: ["file_path"],
    },
  },
},

  {
    type: "function",
    function: {
      name: "write_file",
      description:
        "Write or overwrite a file on disk. Creates parent directories if needed.",
      parameters: {
        type: "object",
        properties: {
          file_path: { type: "string", description: "Path to write to" },
          content: { type: "string", description: "Content to write" },
        },
        required: ["file_path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_dir",
      description: "List files and directories at a given path.",
      parameters: {
        type: "object",
        properties: {
          dir: {
            type: "string",
            description: "Directory path (defaults to current directory)",
          },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "bash_command",
      description:
        "Run a bash command and return stdout/stderr/exitCode. Use for system info, git, npm, processes. Output is ground truth.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "The bash command to run" },
          timeout: {
            type: "number",
            description: "Timeout in ms (default 30000)",
          },
          cwd: {
            type: "string",
            description: "Working directory (absolute path)",
          },
          env: {
            type: "object",
            additionalProperties: { type: "string" },
            description: "Environment variables to set for the command",
          },
          max_output_bytes: {
            type: "number",
            description: "Cap captured output (UI should show if truncated)",
          },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "fetch_url",
      description:
        "Fetch a URL and return its text content (HTML stripped). Use for docs, APIs, web pages.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "The URL to fetch" },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_files",
      description:
        "Search for files matching a name pattern under a directory.",
      parameters: {
        type: "object",
        properties: {
          pattern: {
            type: "string",
            description: "Filename pattern e.g. '*.js' or 'server.js'",
          },
          dir: {
            type: "string",
            description: "Root directory to search from (default: current)",
          },
        },
        required: ["pattern"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "file_exists",
      description:
        "Check whether a file or directory exists and get basic stats.",
      parameters: {
        type: "object",
        properties: {
          file_path: { type: "string", description: "Path to check" },
        },
        required: ["file_path"],
      },
    },
  },
];
// =============================                                  // Conversation Store                                             // =============================
const DATA_DIR = path.join(__dirname, "data");
const CONV_PATH = path.join(DATA_DIR, "conversations.json");
const UPLOADS_DIR = path.join(__dirname, "uploads");
function ensureStore() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOADS_DIR))
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  if (!fs.existsSync(CONV_PATH))
    fs.writeFileSync(CONV_PATH, JSON.stringify({ conversations: [] }, null, 2));
}
ensureStore();

function readConvs() {
  ensureStore();
  try {
    return JSON.parse(fs.readFileSync(CONV_PATH, "utf8")).conversations || [];
  } catch {
    return [];
  }
}
function writeConvs(conversations) {
  ensureStore();
  const tmp = CONV_PATH + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify({ conversations }, null, 2));
  fs.renameSync(tmp, CONV_PATH);
}
function nowISO() {
  return new Date().toISOString();
}

function upsertConversation({ id, messages, title }) {
  const conversations = readConvs();
  const idx = conversations.findIndex((c) => c.id === id);
  const firstUser =
    (Array.isArray(messages) ? messages : []).find(
      (m) => m?.role === "user" && typeof m?.content === "string",
    )?.content || "New Chat";
  const autoTitle = firstUser.toString().trim().slice(0, 80) || "New Chat";
  if (idx === -1) {
    const conv = {
      id,
      title: title || autoTitle,
      createdAt: nowISO(),
      updatedAt: nowISO(),
      messages: messages || [],
    };
    conversations.push(conv);
    writeConvs(conversations);
    return conv;
  } else {
    const c = conversations[idx];
    c.updatedAt = nowISO();
    if (typeof title === "string") c.title = title.slice(0, 120);
    c.messages = Array.isArray(messages) ? messages : c.messages;
    conversations[idx] = c;
    writeConvs(conversations);
    return c;
  }
}
// =============================
// API: Models + Tools info                                       // =============================

app.get("/api/horus/models", (req, res) => {
  res.json(Object.values(MODELS));
});

app.post("/api/horus/model", (req, res) => {
  const requested = (req.body.model || "auto").toString();
  const valid = ["auto", ...Object.values(MODELS)];
  lockedModel = valid.includes(requested) ? requested : "auto";
  res.json({ ok: true, lockedModel });
});
app.get("/api/horus/tools", (req, res) => {
  res.json({
    tools: TOOL_DEFINITIONS.map((td) => ({
      name: td.function.name,
      description: td.function.description,
    })),
  });
});

// =============================
// Streaming Bash Helper
// =============================
// Runs a bash command with spawn so stdout/stderr stream live as tool_chunk events.                                                // Resolves with { success, stdout, stderr, exitCode } when the process closes.
function runBashStreaming(args, runId, send) {
  return new Promise((resolve) => {
    const { command, timeout = 30000, cwd, env, max_output_bytes } = args;
    const maxBytes = typeof max_output_bytes === "number" && max_output_bytes > 0
      ? max_output_bytes
      : Infinity;
    let stdout = "";
    let stderr = "";
    let settled = false;
    const spawnOpts = {};
    if (cwd) spawnOpts.cwd = path.resolve(expandPath(cwd));
    if (env && typeof env === "object") spawnOpts.env = { ...process.env, ...env };
    const proc = spawn("/bin/bash", ["-c", command], spawnOpts);
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      proc.kill("SIGTERM");
      resolve({
        success: false,
        error: `Timeout after ${timeout}ms`,
        stdout,
        stderr,
        exitCode: 124,
      });
    }, timeout);

    proc.stdout.on("data", (chunk) => {
      const text = chunk.toString();
      send({ type: "tool_chunk", runId, stream: "stdout", chunk: text });
      if (stdout.length < maxBytes) stdout += text.slice(0, maxBytes - stdout.length);
    });

    proc.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      send({ type: "tool_chunk", runId, stream: "stderr", chunk: text });
      if (stderr.length < maxBytes) stderr += text.slice(0, maxBytes - stderr.length);
    });

    proc.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ success: code === 0, stdout, stderr, exitCode: code ?? 1 });
    });
    proc.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        success: false,
        error: err.message,
        stdout,
        stderr,
        exitCode: 1,
      });
    });
  });
}
// =============================
// Cap tool result before adding to model context (mirrors SSE output caps)
// =============================
function capResultForContext(result) {
  if (typeof result === "string") return result.slice(0, 12000);
  const r = { ...result };
  if (typeof r.stdout === "string" && r.stdout.length > 10000)
    r.stdout = r.stdout.slice(0, 10000) + "\n[truncated]";
  if (typeof r.stderr === "string" && r.stderr.length > 2000)
    r.stderr = r.stderr.slice(0, 2000) + "\n[truncated]";
  if (Array.isArray(r.attempts)) {
    r.attempts = r.attempts.map((a) => ({
      ...a,
      stdout: typeof a.stdout === "string" && a.stdout.length > 10000
        ? a.stdout.slice(0, 10000) + "\n[truncated]" : a.stdout,
      stderr: typeof a.stderr === "string" && a.stderr.length > 2000
        ? a.stderr.slice(0, 2000) + "\n[truncated]" : a.stderr,
    }));
  }
  return JSON.stringify(r);
}
// =============================
// Smart Command Normalization (Minimal)
// =============================
function normalizeCommand(command) {
  const trimmed = command.trim();
  // ping normalization: avoid hangs
  if (trimmed.startsWith("ping ")) {
    if (!/\s-c\s/.test(trimmed)) {
      return trimmed.replace(/^ping\s+/, "ping -c 4 ");
    }
  }

  // traceroute normalization: avoid reverse DNS delays
  if (trimmed.startsWith("traceroute ") && !/\s-n\s/.test(trimmed)) {
    return trimmed.replace(/^traceroute\s+/, "traceroute -n ");
  }

  return trimmed;
}


// Streaming Chat with Tool Loop
// =============================

const MAX_TOOL_ROUNDS = 10;

app.post("/api/horus/chat/stream", async (req, res) => {
  const { messages: incomingMessages, conversationId, model: clientModel } = req.body;
  const id = conversationId || uuidv4();

    // Load history and merge with incoming
    const existing = readConvs().find((c) => c.id === id);
  const prior = existing?.messages || [];
  const incoming = Array.isArray(incomingMessages) ? incomingMessages : [];
  const messages =
    incoming.length <= 1 && prior.length ? [...prior, ...incoming] : incoming;

  const lastUserText =
    messages
      .slice()
      .reverse()
      .find((m) => m?.role === "user")
      ?.content?.toString() || "";

  const hasImage = messages.some(
    (m) =>
      (Array.isArray(m?.images) && m.images.length) ||
      (Array.isArray(m?.content) &&
        m.content.some((p) => p?.type === "image_url")),
  );
  const validModels = new Set(["auto", ...Object.values(MODELS)]);
  const model =
    clientModel && clientModel !== "auto" && validModels.has(clientModel)
      ? clientModel
      : route(lastUserText, hasImage);

  // Checkpoint save — preserves prompt even if server crashes mid-generation
  upsertConversation({ id, messages });

  // SSE setup
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  // Safe write — never throws on a closed/destroyed socket
  const send = (obj) => {
    if (res.writableEnded || res.destroyed) return;
    try {
      res.write(`data: ${JSON.stringify(obj)}\n\n`);
    } catch {}
  };

  // AbortController available for future use (not auto-triggered on close —
  // CLI clients close the write side early which would abort Ollama prematurely)
  send({ type: "meta", model, conversationId: id });

  let currentMessages = [...messages];


  if (currentMessages[0]?.role !== "system") {
    currentMessages.unshift({ role: "system", content: SYSTEM_PROMPT });
  }

  let assistantText = "";

  // ---- Tool-calling loop ----
  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    console.log(`[horus] round ${round + 1}/${MAX_TOOL_ROUNDS} model=${model}`);
    send({ type: "status", round: round + 1, max: MAX_TOOL_ROUNDS, model });

let response;

// Per-model timeout
const ollamaTimeoutMs =
  model === MODELS.FAST ? 30_000 :
  model === MODELS.CODE ? 180_000 :
  model === MODELS.REASON ? 180_000 :
  120_000;

const reqController = new AbortController();
const ollamaTimer = setTimeout(() => {
  try { reqController.abort(); } catch {}
}, ollamaTimeoutMs);

try {
  response = await fetch(OLLAMA, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: reqController.signal,
    body: JSON.stringify({
      model,
      stream: false,
      keep_alive: 0,
      messages: currentMessages,
      tools: TOOL_DEFINITIONS,
    }),
  });
} catch (err) {
  console.error("[horus] Ollama fetch error:", err.message);
  send({ type: "error", error: `Ollama unreachable: ${err.message}` });
  send({ type: "done" });
  if (!res.writableEnded) res.end();
  return;
} finally {
  clearTimeout(ollamaTimer);
}

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      send({ type: "error", error: `Ollama ${response.status}: ${body}` });
      send({ type: "done" });
      if (!res.writableEnded) res.end();
      return;
    }

    let data;
    try {
      data = await response.json();
    } catch (err) {
      send({ type: "error", error: "Invalid JSON from Ollama" });
      send({ type: "done" });
      if (!res.writableEnded) res.end();
      return;
    }

    const msg = data.message;
    if (!msg) {
      send({ type: "error", error: "Empty message from Ollama" });
      send({ type: "done" });
      if (!res.writableEnded) res.end();
      return;
    }

    // Detect and normalise this so the tool loop still executes correctly.
    if ((!msg.tool_calls || msg.tool_calls.length === 0) && msg.content) {
      try {
        const parsed = JSON.parse(msg.content.trim());
        if (parsed.name && (parsed.arguments || parsed.parameters)) {
          msg.tool_calls = [
            {
              function: {
                name: parsed.name,
                arguments: parsed.arguments || parsed.parameters,
              },
            },
          ];
        }
      } catch (_) {
        // Not JSON — genuine final answer, fall through normally
      }
    }

    // No tool calls — this is the final answer, send it out
    if (!msg.tool_calls || msg.tool_calls.length === 0) {
      assistantText = msg.content || "";
      send({ type: "token", text: assistantText });
      break;
    }

    // Has tool calls — add assistant turn then execute each tool
    currentMessages.push({
      role: "assistant",
      content: "",
      tool_calls: msg.tool_calls,
    });

    send({ type: "tools", tools: msg.tool_calls.map((tc) => tc.function) });

    for (const tc of msg.tool_calls) {
      const name = tc.function.name;
      let args = tc.function.arguments;
      if (typeof args === "string") {
        try {
          args = JSON.parse(args);
        } catch {
          args = {};
        }
      }

      const runId = uuidv4();
      const startTs = Date.now();

      console.log(`[horus] tool: ${name}`, args);
      send({ type: "tool_start", tool: name, args, runId, ts: startTs });

      let result;
      let exitCode = 0;

      try {
        if (name === "bash_command") {
          const attempts = [];

          // Attempt 1: normalized base command
          const baseCommand = normalizeCommand(args.command);
          let attemptResult = await runBashStreaming(
            { ...args, command: baseCommand },
            runId,
            send,
          );

          attempts.push({
            command: baseCommand,
            exitCode: attemptResult.exitCode,
            stdout: attemptResult.stdout,
            stderr: attemptResult.stderr,
          });

          // DNS retry for single-label ping targets
          if (
            !attemptResult.success &&
            /^ping\s/.test(baseCommand) &&
            /name resolution|Name or service not known/i.test(
              attemptResult.stderr,
            )
          ) {
            const parts = baseCommand.split(/\s+/);
            const target = parts[parts.length - 1];

            if (!target.includes(".") && !/^\d+\.\d+\.\d+\.\d+$/.test(target)) {
              const retryCommand = baseCommand.replace(target, `${target}.com`);

              attemptResult = await runBashStreaming(
                { ...args, command: retryCommand },
                runId,
                send,
              );

              attempts.push({
                command: retryCommand,
                exitCode: attemptResult.exitCode,
                stdout: attemptResult.stdout,
                stderr: attemptResult.stderr,
              });
            }
          }
          result = {
            success: attemptResult.success,
            stdout: attemptResult.stdout,
            stderr: attemptResult.stderr,
            exitCode: attemptResult.exitCode,
            attempts,
          };

          exitCode =
            typeof result.exitCode === "number"
              ? result.exitCode
              : result.success
                ? 0
                : 1;
        } else if (TOOLS[name]) {
          // Non-streaming tools: emit heartbeat ticks so the UI timer stays alive
          const tickId = setInterval(
            () => send({ type: "tool_tick", runId, ts: Date.now() }),
            500,
          );
          try {
            result = await Promise.race([
              Promise.resolve(TOOLS[name](args)),
              new Promise((_, reject) =>
                setTimeout(
                  () => reject(new Error("Tool timeout after 60s")),
                  60000,
                ),
              ),
            ]);
            exitCode = 0;
          } finally {
            clearInterval(tickId);
          }
        } else {
          result = { error: `Unknown tool: ${name}` };
          exitCode = 1;
        }
      } catch (err) {
        result = { error: err.message };
        exitCode = 1;
        send({
          type: "tool_error",
          runId,
          message: err.message,
          ts: Date.now(),
        });
      }

      const durationMs = Date.now() - startTs;
      send({ type: "tool_end", runId, exitCode, durationMs });

      // Emit final stdout/stderr (supplements streaming chunks; fills output if no chunks came)
      const outStdout =
        typeof result === "string"
          ? result
          : result?.stdout != null
            ? String(result.stdout)
            : "";
      const outStderr =
        typeof result === "string"
          ? ""
          : result?.stderr != null
            ? String(result.stderr)
            : "";
      send({
        type: "tool_output",
        runId,
        stdout: outStdout.slice(0, 10000),
        stderr: outStderr.slice(0, 2000),
      });

      console.log(
        `[horus] tool result: ${name}`,
        JSON.stringify(result).slice(0, 200),
      );
      send({ type: "tool_result", name, result });

      currentMessages.push({
        role: "tool",
        name,
        content: capResultForContext(result),
      });
    }
    // Loop back — model sees tool results and decides next step
  }

  // Persist final conversation
  const finalMessages = assistantText.trim()
    ? [...currentMessages, { role: "assistant", content: assistantText }]
    : currentMessages;
  upsertConversation({ id, messages: finalMessages });

  send({ type: "done" });
  if (!res.writableEnded) res.end();
});

// =============================
// Conversations CRUD
// =============================

app.get("/api/conversations", (req, res) => {
  const convs = readConvs().sort((a, b) =>
    (b.updatedAt || "").localeCompare(a.updatedAt || ""),
  );
  res.json({
    conversations: convs.map((c) => ({
      id: c.id,
      title: c.title,
      updatedAt: c.updatedAt,
      messageCount: c.messages?.length || 0,
    })),
  });
});

app.get("/api/conversations/:id", (req, res) => {
  const conv = readConvs().find((c) => c.id === req.params.id);
  if (!conv) return res.status(404).json({ error: "not_found" });
  res.json({ conversation: conv });
});

app.post("/api/conversations", (req, res) => {
  const id =
    req.body?.id && typeof req.body.id === "string" ? req.body.id : uuidv4();
  const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
  let title =
    req.body?.title && typeof req.body.title === "string"
      ? req.body.title.slice(0, 120)
      : null;
  if (!title) {
    const firstUser = messages.find(
      (m) => m?.role === "user" && typeof m?.content === "string",
    );
    title = firstUser ? firstUser.content.trim().slice(0, 80) : "New Chat";
  }
  const conversations = readConvs();
  const idx = conversations.findIndex((c) => c.id === id);
  let conv;
  if (idx === -1) {
    conv = { id, title, createdAt: nowISO(), updatedAt: nowISO(), messages };
    conversations.push(conv);
  } else {
    conv = conversations[idx];
    conv.title = title;
    conv.messages = messages;
    conv.updatedAt = nowISO();
    conversations[idx] = conv;
  }
  writeConvs(conversations);
  res.json({ conversation: conv });
});

app.patch("/api/conversations/:id", (req, res) => {
  const conversations = readConvs();
  const idx = conversations.findIndex((c) => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "not_found" });
  const c = conversations[idx];
  if (typeof req.body?.title === "string")
    c.title = req.body.title.slice(0, 120);
  if (Array.isArray(req.body?.messages)) c.messages = req.body.messages;
  c.updatedAt = nowISO();
  conversations[idx] = c;
  writeConvs(conversations);
  res.json(c);
});

app.delete("/api/conversations/:id", (req, res) => {
  const conversations = readConvs();
  const next = conversations.filter((c) => c.id !== req.params.id);
  if (next.length === conversations.length)
    return res.status(404).json({ error: "not_found" });
  writeConvs(next);
  res.json({ ok: true });
});

// =============================                                  // Uploads                                                        // =============================

// Returns file content for AI analysis: base64 for images, text for text files
app.get("/api/uploads/:filename/content", (req, res) => {
  const filename = path.basename(req.params.filename);
  const resolved = path.resolve(path.join(UPLOADS_DIR, filename));
  if (!resolved.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  if (!fs.existsSync(resolved)) {
    return res.status(404).json({ error: "Not found" });
  }
  const ext = path.extname(filename).toLowerCase();
  const imageExts = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp"]);
  const textExts  = new Set([".txt", ".md", ".json", ".js", ".ts", ".py", ".sh",
    ".bash", ".csv", ".log", ".html", ".css", ".xml", ".yaml", ".yml",
    ".toml", ".ini", ".env", ".sql", ".rs", ".go", ".java", ".c", ".cpp", ".h"]);
  if (imageExts.has(ext)) {
    const data   = fs.readFileSync(resolved);
    const base64 = data.toString("base64");
    const mimeMap = { ".jpg":"image/jpeg", ".jpeg":"image/jpeg", ".png":"image/png",
                      ".gif":"image/gif",  ".webp":"image/webp",  ".bmp":"image/bmp" };
    return res.json({ type: "image", base64, mimeType: mimeMap[ext] || "image/jpeg" });
  }
  try {
    const text = fs.readFileSync(resolved, "utf8");
    const label = textExts.has(ext) ? "text" : "text";
    return res.json({ type: label, content: text.slice(0, 50000) });
  } catch {
    return res.json({ type: "unsupported",
      message: `${filename} is a binary file type not supported for direct analysis.` });
  }
});

app.get("/api/uploads", (req, res) => {
  ensureStore();
  const files = fs
    .readdirSync(UPLOADS_DIR)
    .filter((f) => !f.startsWith("."))
    .map((name) => {
      const p = path.join(UPLOADS_DIR, name);
      const st = fs.statSync(p);
      return {
        name,
        size: st.size,
        mtime: st.mtime.toISOString(),
        url: `/uploads/${encodeURIComponent(name)}`,
      };
    })
    .sort((a, b) => b.mtime.localeCompare(a.mtime));
  res.json(files);
});
const multerStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]+/g, "_");
    cb(null, `${Date.now()}_${safe}`);
  },
});
const BLOCKED_EXTS = new Set([
  ".exe",
  ".bat",
  ".cmd",
  ".msi",
  ".ps1",
  ".dmg",
  ".deb",
  ".rpm",
]);
const upload = multer({
  storage: multerStorage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    BLOCKED_EXTS.has(ext)
      ? cb(new Error(`Blocked file type: ${ext}`))
      : cb(null, true);
  },
});
app.post("/api/upload", upload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "missing_file" });
  res.json({
    ok: true,
    file: {
      name: req.file.filename,
      original: req.file.originalname,
      size: req.file.size,
      url: `/uploads/${encodeURIComponent(req.file.filename)}`,
    },
  });
});
app.use("/uploads", express.static(UPLOADS_DIR)); // Catch multer and general errors
app.use((err, _req, res, _next) => {
  if (err?.code === "LIMIT_FILE_SIZE")
    return res.status(413).json({ error: "file_too_large" });
  if (err?.message?.startsWith("Blocked file type"))
    return res.status(400).json({ error: err.message });
  res.status(500).json({ error: err.message || "internal_error" });
});

// ═════════════════════════════════════════════════════════════════════════════
// PTY SESSION MANAGER + HTTP ENDPOINTS + TOOL REGISTRATION
// Additive block — only active when HORUS_ENABLE_PTY=1 AND node-pty loaded.
// Nothing above this block is modified.
// ═════════════════════════════════════════════════════════════════════════════
if (process.env.HORUS_ENABLE_PTY === "1" && nodePty) {

  const PTY_IDLE_MS    = 30 * 60 * 1000; // 30-min idle → auto-kill
  const PTY_BUF_BYTES  = 200 * 1024;     // per-session output ring buffer size
  const PTY_ID_RE      = /^[a-zA-Z0-9_-]{1,64}$/;

  /**
   * Session map: id → { term, buf[], bufBytes, lastActive, listeners }
   * @type {Map<string, {term:any, buf:string[], bufBytes:number, lastActive:number, listeners:Set<Function>}>}
   */
  const ptyMap = new Map();

  function validatePtyId(id) {
    return typeof id === "string" && PTY_ID_RE.test(id);
  }

  function getOrCreatePty(id) {
    if (ptyMap.has(id)) {
      const s = ptyMap.get(id);
      s.lastActive = Date.now();
      return s;
    }
    const shell = process.env.SHELL || "/bin/bash";
    const term = nodePty.spawn(shell, [], {
      name: "xterm-256color",
      cols: 120,
      rows: 30,
      cwd:  process.cwd(),
      env:  { ...process.env, TERM: "xterm-256color" },
    });
    const session = {
      term,
      buf:        [],
      bufBytes:   0,
      lastActive: Date.now(),
      listeners:  new Set(),
    };
    ptyMap.set(id, session);

    term.onData((data) => {
      // Append to ring buffer, trim oldest chunks if over limit
      session.buf.push(data);
      session.bufBytes += data.length;
      while (session.bufBytes > PTY_BUF_BYTES && session.buf.length > 1) {
        session.bufBytes -= session.buf.shift().length;
      }
      session.lastActive = Date.now();
      // Broadcast to all live SSE listeners
      for (const fn of session.listeners) { try { fn(data); } catch (_) {} }
    });

    term.onExit(() => {
      if (ptyMap.get(id) === session) ptyMap.delete(id);
      console.log(`[pty] session '${id}' exited`);
    });

    console.log(`[pty] spawned session '${id}' shell=${shell}`);
    return session;
  }

  function closePty(id) {
    const s = ptyMap.get(id);
    if (!s) return false;
    try { s.term.kill(); } catch (_) {}
    ptyMap.delete(id);
    console.log(`[pty] closed session '${id}'`);
    return true;
  }

  // Idle-kill ticker — runs every 5 min, kills sessions idle for > 30 min
  setInterval(() => {
    const now = Date.now();
    for (const [id, s] of ptyMap) {
      if (now - s.lastActive > PTY_IDLE_MS) {
        console.log(`[pty] idle-killing session '${id}'`);
        closePty(id);
      }
    }
  }, 60 * 1000).unref();

  // ── Token-bucket rate limiter for write endpoint ─────────────────────────
  // Per session: burst cap 60, refill rate 20 tokens/sec
  const ptyBuckets     = new Map();
  const PTY_BUCKET_CAP = 60;
  const PTY_BUCKET_RATE = 20; // tokens per second

  function ptyWriteAllowed(id) {
    const now = Date.now();
    if (!ptyBuckets.has(id)) ptyBuckets.set(id, { tokens: PTY_BUCKET_CAP, ts: now });
    const b = ptyBuckets.get(id);
    b.tokens = Math.min(PTY_BUCKET_CAP, b.tokens + (now - b.ts) / 1000 * PTY_BUCKET_RATE);
    b.ts = now;
    if (b.tokens >= 1) { b.tokens--; return true; }
    return false;
  }

  // ── GET /api/horus/pty/:id/stream  (Server-Sent Events) ─────────────────
  // Auth: covered by the app-wide basicAuthMiddleware() applied at startup.
  // On connect: replays buffered output, then streams live output.
  app.get("/api/horus/pty/:id/stream", (req, res) => {
    const { id } = req.params;
    if (!validatePtyId(id)) return res.status(400).json({ error: "Invalid session id" });

    const session = getOrCreatePty(id);

    res.setHeader("Content-Type",      "text/event-stream");
    res.setHeader("Cache-Control",     "no-cache");
    res.setHeader("Connection",        "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    const push = (data) => {
      if (res.writableEnded || res.destroyed) return;
      try { res.write(`data: ${JSON.stringify({ data })}\n\n`); } catch (_) {}
    };

    // Replay buffered output so new connections see recent context
    for (const chunk of session.buf) push(chunk);

    // Register live listener; remove on disconnect
    session.listeners.add(push);
    req.on("close", () => session.listeners.delete(push));
  });

  // ── POST /api/horus/pty/:id/write ────────────────────────────────────────
  // Body: { "input": "ls -la\n" }
  app.post("/api/horus/pty/:id/write", (req, res) => {
    const { id } = req.params;
    if (!validatePtyId(id))   return res.status(400).json({ error: "Invalid session id" });
    if (!ptyWriteAllowed(id)) return res.status(429).json({ error: "Rate limited" });
    const input = req.body?.input;
    if (typeof input !== "string") return res.status(400).json({ error: "Missing input" });
    const session = getOrCreatePty(id);
    try {
      session.term.write(input);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── POST /api/horus/pty/:id/resize ───────────────────────────────────────
  // Body: { "cols": 120, "rows": 30 }
  app.post("/api/horus/pty/:id/resize", (req, res) => {
    const { id } = req.params;
    if (!validatePtyId(id)) return res.status(400).json({ error: "Invalid session id" });
    const cols = Math.max(1, Math.min(500, parseInt(req.body?.cols, 10) || 120));
    const rows = Math.max(1, Math.min(200, parseInt(req.body?.rows, 10) || 30));
    const session = getOrCreatePty(id);
    try {
      session.term.resize(cols, rows);
      res.json({ ok: true, cols, rows });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── POST /api/horus/pty/:id/close ────────────────────────────────────────
  app.post("/api/horus/pty/:id/close", (req, res) => {
    const { id } = req.params;
    if (!validatePtyId(id)) return res.status(400).json({ error: "Invalid session id" });
    res.json({ ok: true, closed: closePty(id) });
  });

  // ── Register pty_command tool (pushes into existing TOOLS + TOOL_DEFINITIONS)
  TOOLS.pty_command = async ({ session = "default", input }) => {
    if (!validatePtyId(session)) return { error: "Invalid session id" };
    if (typeof input !== "string" || !input) return { error: "Missing input" };
    const s = getOrCreatePty(session);
    s.term.write(input);
    return {
      ok: true,
      session,
      note: `Input written to PTY session '${session}'. ` +
            `Connect to /api/horus/pty/${session}/stream to read live output.`,
    };
  };

  TOOL_DEFINITIONS.push({
    type: "function",
    function: {
      name: "pty_command",
      description:
        "Write keystrokes/commands to a persistent pseudo-terminal (PTY) session. " +
        "Use this — NOT bash_command — for programs that require a real TTY: " +
        "nano, top, htop, ssh prompts, " +
        "interactive REPLs, sudo password prompts, etc. " +
        "This call is non-blocking: it sends the input and returns immediately. " +
        "Include '\\n' at the end to submit a line. Send '\\x03' for Ctrl+C. " +
        "Session 'default' is the shared persistent shell that persists across calls.",
      parameters: {
        type: "object",
        properties: {
          session: {
            type: "string",
            description:
              "PTY session name (alphanumeric, underscores, hyphens; max 64 chars). " +
              "Defaults to 'default'. Use different names for separate isolated terminals.",
          },
          input: {
            type: "string",
            description:
              "Raw keystrokes to write to the terminal, e.g. \"\\x03\" for Ctrl+C or \"\\t\" for Tab completion.",
          },
        },
        required: ["input"],
      },
    },
  });

  console.log("[pty] PTY session manager ready — /api/horus/pty/*");
}
// ── END PTY BLOCK ─────────────────────────────────────────────────────────────

// =============================
// Start
// =============================

app.listen(PORT, "127.0.0.1", () => {
  console.log(`Horus running on http://127.0.0.1:${PORT}`);
});
