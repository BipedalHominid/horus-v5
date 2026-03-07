#!/usr/bin/env node
/**
 * horus/cli.js
 *
 * Features:
 * - Persistent in-session memory (sends full history every turn)
 * - Server-honored model selection: switch model <name> / auto
 * - list models (from Ollama tags)
 * - list tools (from Horus server)
 * - run <cmd> (executes locally on the CLI machine, not the server)
 * - Sends X-HORUS-TOKEN to /api/* endpoints (required by your new server.js)
 *
 * Requirements:
 * - Node.js 18+ (you have v20, good)
 * - HORUS_TOKEN must be set in environment for CLI calls:
 *     export HORUS_TOKEN="yourtoken"
 */

import readline from "readline";
import { exec as _exec } from "child_process";
import { promisify } from "util";

const exec = promisify(_exec);

const BASE = process.env.HORUS_BASE_URL || "http://127.0.0.1:8080";
const OLLAMA_TAGS = process.env.OLLAMA_TAGS_URL || "http://127.0.0.1:11434/api/tags";
const HORUS_TOKEN = (process.env.HORUS_TOKEN || "").toString();

const HORUS_USER = (process.env.HORUS_USER || "").toString();
const HORUS_PASS = (process.env.HORUS_PASS || "").toString();

// Stable conversation id for CLI session (server will persist this thread)
const conversationId = process.env.HORUS_CONVERSATION_ID || "cli-main";

// Active model selection for CLI (server honors req.body.model unless "auto")
let activeModel = "auto";

// Full conversation history for this CLI session
const history = [];

// --- Helpers ---
function apiHeaders(json = true) {
  const h = {};
  if (json) h["Content-Type"] = "application/json";

  // Prefer Basic Auth if provided
  if (HORUS_USER && HORUS_PASS) {
    const tok = Buffer.from(`${HORUS_USER}:${HORUS_PASS}`).toString("base64");
    h["Authorization"] = `Basic ${tok}`;
  }

  // Optional token auth (if your server uses it)
  if (HORUS_TOKEN) h["X-HORUS-TOKEN"] = HORUS_TOKEN;

  return h;
}
function requireAuthOrWarn() {
  if (!HORUS_TOKEN && !(HORUS_USER && HORUS_PASS)) {
    console.log("⚠️  No auth configured for Horus CLI.");
    console.log('    Set HORUS_USER/HORUS_PASS or HORUS_TOKEN\n');
  }
}

function updatePrompt() {
  rl.setPrompt(`You (${activeModel}): `);
}

function switchModel(name) {
  activeModel = (name || "auto").trim() || "auto";
  console.log(`✓ Switched to model: ${activeModel}`);
  updatePrompt();
}

async function safeReadResponseText(res) {
  try {
    return await res.text();
  } catch {
    return "";
  }
}

// --- Core chat send (SSE stream) ---
async function send(msg) {
  requireAuthOrWarn();

  history.push({ role: "user", content: msg });

  let res;
  try {
    res = await fetch(BASE + "/api/horus/chat/stream", {
      method: "POST",
      headers: apiHeaders(true),
      body: JSON.stringify({
        conversationId,
        model: activeModel,
        messages: history,
      }),
    });
  } catch (e) {
    console.log(`Horus (error): Failed to reach server: ${String(e?.message || e)}`);
    return;
  }

  if (!res.ok) {
    const body = await safeReadResponseText(res);
    console.log(`Horus (error): HTTP ${res.status}${body ? `\n${body}` : ""}`);
    return;
  }

  if (!res.body) {
    console.log("Horus (error): No response body (stream missing).");
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();

  let buffer = "";
  let printed = false;

  let assistantText = "";

  const printPrefixIfNeeded = () => {
    if (!printed) {
      process.stdout.write("\nHorus: ");
      printed = true;
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    let idx;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const rawEventBlock = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);

      for (const line of rawEventBlock.split("\n")) {
        if (!line.startsWith("data:")) continue;
        const dataStr = line.slice(5).trim();
        if (!dataStr) continue;

        let ev;
        try {
          ev = JSON.parse(dataStr);
        } catch {
          continue;
        }

        if (ev.type === "meta" && ev.model) {
          process.stdout.write(`\n(model: ${ev.model})\n`);
          continue;
        }

        if (ev.type === "tool_start" && ev.tool) {
          process.stdout.write(`\n[tool_start] ${ev.tool}\n`);
          continue;
        }

        if (ev.type === "tool_end" && ev.tool) {
          process.stdout.write(`\n[tool_end] ${ev.tool}${typeof ev.ms === "number" ? ` (${ev.ms}ms)` : ""}\n`);
          continue;
        }

        if (ev.type === "token" && typeof ev.text === "string") {
          assistantText += ev.text;
          printPrefixIfNeeded();
          process.stdout.write(ev.text);
          continue;
        }

        if (ev.type === "error") {
          if (printed) process.stdout.write("\n");
          process.stdout.write(
            `Horus (error): ${ev.error || "unknown error"}${ev.details ? `\nDetails: ${ev.details}` : ""}\n`
          );
          // Do not append partial assistantText on error
          return;
        }

        if (ev.type === "done") {
          if (assistantText.trim().length) {
            history.push({ role: "assistant", content: assistantText });
          }
          if (printed) process.stdout.write("\n");
          return;
        }
      }
    }
  }

  // Stream ended without a done event (still store what we got)
  if (assistantText.trim().length) {
    history.push({ role: "assistant", content: assistantText });
  }
  if (printed) process.stdout.write("\n");
}

// --- Tool command parser ---
// Detects "bash_command <cmd>" and "bash_command" (bare).
// Returns:
//   { json: string }  – serialised tool-call payload ready to send
//   { usage: true }   – bare command with no args; show hint instead
//   null              – not a tool command; treat as normal chat
function parseToolCommand(raw) {
  if (raw === "bash_command") {
    return { usage: true };
  }
  if (raw.startsWith("bash_command ")) {
    const cmd = raw.slice("bash_command ".length);
    return { json: JSON.stringify({ tool: "bash_command", args: { cmd } }) };
  }
  return null;
}

// --- CLI commands ---
async function listModels() {
  try {
    const res = await fetch(OLLAMA_TAGS);
    if (!res.ok) {
      console.log(`✗ Failed to list models (HTTP ${res.status})`);
      return;
    }
    const data = await res.json();
    const models = data?.models || [];
    if (!models.length) {
      console.log("No models found.");
      return;
    }
    console.log("\n=== Available Models ===");
    models.forEach((m, i) => console.log(`${i + 1}. ${m.name}`));
    console.log("");
  } catch (e) {
    console.log(`✗ Failed to list models: ${String(e?.message || e)}`);
  }
}

async function listTools() {
  requireAuthOrWarn();
  try {
    const res = await fetch(BASE + "/api/horus/tools", {
      headers: apiHeaders(false),
    });
    if (!res.ok) {
      const body = await safeReadResponseText(res);
      console.log(`✗ Failed to list tools (HTTP ${res.status})${body ? `\n${body}` : ""}`);
      return;
    }
    const data = await res.json();
    const tools = data?.tools || [];
    if (!tools.length) {
      console.log("No tools found.");
      return;
    }
    console.log("\n🛠️ Tools:");
    tools.forEach((t) => console.log(`- ${t.name}`));
    console.log("");
  } catch (e) {
    console.log(`✗ Failed to list tools: ${String(e?.message || e)}`);
  }
}

// Runs local shell commands on the CLI machine (NOT through the AI / server).
// Special-case pm2 logs to avoid hanging forever.
async function runCommand(cmd) {
  let actual = cmd.trim();
  if (/^pm2\s+logs$/i.test(actual)) {
    actual = "pm2 logs --lines 50 --nostream";
  }

  try {
    const { stdout, stderr } = await exec(actual, {
      timeout: 600000, // 10 minutes
      maxBuffer: 10 * 1024 * 1024, // 10MB
    });

    if (stdout?.trim()) process.stdout.write(stdout.endsWith("\n") ? stdout : stdout + "\n");
    if (stderr?.trim()) process.stderr.write(stderr.endsWith("\n") ? stderr : stderr + "\n");
  } catch (e) {
    const msg = e?.stderr || e?.message || String(e);
    console.log(`✗ Command failed: ${msg}`);
  }
}

async function handleCommand(input) {
  if (/^(exit|quit)$/i.test(input)) process.exit(0);

  if (/^help$/i.test(input)) {
    console.log(`
Commands:
  list models
  list tools
  switch model <name|auto>
  run <bash command>          – run locally on this machine
  bash_command <shell cmd>   – send directly to server tool (no LLM)
  exit
`.trim());
    console.log("");
    return true;
  }

  if (/^list\s+models$/i.test(input)) {
    await listModels();
    return true;
  }

  if (/^list\s+tools$/i.test(input)) {
    await listTools();
    return true;
  }

  const m = input.match(/^switch\s+model\s+(.+)$/i);
  if (m) {
    switchModel(m[1]);
    return true;
  }

  const r = input.match(/^run\s+(.+)$/i);
  if (r) {
    await runCommand(r[1]);
    return true;
  }

  return false;
}

// --- Readline boot ---
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

updatePrompt();
rl.prompt();

rl.on("line", async (line) => {
  const raw = line.trim();
  if (!raw) return rl.prompt();

  // Commands first
  if (await handleCommand(raw)) return rl.prompt();

  // Tool command parsing — client-side, never reaches the LLM.
  const toolCmd = parseToolCommand(raw);
  if (toolCmd) {
    if (toolCmd.usage) {
      console.log("Usage: bash_command <shell command>");
      console.log("       bash_command ls -la /tmp");
      console.log("");
    } else {
      rl.pause();
      try {
        await send(toolCmd.json);
      } finally {
        rl.resume();
      }
    }
    return rl.prompt();
  }

  // Chat
  rl.pause();
  try {
    await send(raw);
  } finally {
    rl.resume();
  }
  rl.prompt();
});
