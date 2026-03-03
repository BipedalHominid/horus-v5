# HORUS

## Local-First AI Agent Platform

Self-Hosted • Multi-Model • Tool-Enabled • GPU-Optimized

------------------------------------------------------------------------

## What Is Horus?

Horus is a self-hosted AI control system that runs entirely on your
hardware.

It combines:

-   Multi-model routing
-   Tool-enabled agent execution
-   Local file and bash control
-   GPU-accelerated inference
-   Secure localhost deployment

No SaaS. No telemetry. No cloud dependency.

You own the models. You own the data. You control execution.

------------------------------------------------------------------------

## Who It's For

Horus is built for:

-   Developers
-   AI builders
-   Cybersecurity operators
-   Homelab enthusiasts
-   GPU workstation owners

If you want "Jarvis locally" --- without duct-taping tools together ---
this is your stack.

------------------------------------------------------------------------

## Core Features

### Multi-Model Routing

Assign dedicated models for:

-   Fast conversational responses
-   Code generation
-   Advanced reasoning
-   Vision processing

Configured via `.env`.

------------------------------------------------------------------------

### Tool-Enabled Agent Framework

Horus can execute:

-   Bash commands
-   File read/write operations
-   Custom tool modules
-   Optional PTY interactive terminal

All locally controlled.

------------------------------------------------------------------------

### Turnkey Installation

``` bash
./install.sh
./start.sh
```

The installer:

-   Installs dependencies
-   Prepares environment
-   Verifies Ollama
-   Creates required directories
-   Guides you through first launch

------------------------------------------------------------------------

### Secure Local Deployment

-   Binds to 127.0.0.1 by default
-   Basic authentication required
-   No external API calls
-   No remote logging
-   No hidden cloud routing

------------------------------------------------------------------------

## Recommended Models

``` bash
ollama pull GLM-4.7-Flash
ollama pull qwen2.5-coder:32b
ollama pull llava:34b
ollama pull llama3.1:8b
```

Works with other Ollama models as well.

------------------------------------------------------------------------

## System Requirements

Minimum: - 16GB RAM (Basic Mode)

Recommended: - 24GB--64GB RAM - NVIDIA GPU for large models

------------------------------------------------------------------------

## Operating Modes

### Advanced Mode (Default)

Full routing + tools + PTY enabled.

### Basic Mode

Lower resource usage for smaller systems.

Set in `.env`:

    HORUS_MODE=basic

------------------------------------------------------------------------

## What You're Buying

Horus Turnkey Edition includes:

-   Clean production-ready codebase
-   Installer scripts
-   Model routing system
-   Tool execution engine
-   Secure defaults
-   Ongoing minor updates (1 year)
-   Private update access

------------------------------------------------------------------------

## Roadmap

Planned improvements:

-   Enhanced logging UI
-   Optional role-based access
-   Advanced routing controls
-   Deployment hardening guide
-   Performance dashboard

------------------------------------------------------------------------

## Disclaimer

Horus enables local tool execution. You are responsible for how it is
configured and deployed.

Do not expose directly to the public internet without proper hardening.

------------------------------------------------------------------------

## Vision

Horus exists for people who want:

-   AI sovereignty
-   Local execution
-   Full control
-   No black-box SaaS dependency

Built for operators. Designed for control.

