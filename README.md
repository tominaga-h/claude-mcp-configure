# MCP Configure

English | [日本語](README.ja.md)

A desktop app for viewing and editing the MCP server settings of Claude Code and Claude Desktop, scope by scope.

`~/.claude.json` holds a lot besides MCP settings (caches, stats, per-project history), so finding and editing `mcpServers` by hand is tedious and easy to get wrong. MCP Configure hides everything else and shows only the MCP servers, in one window.

![Main window mockup](design/mockup-main.webp)

## Features

- List MCP servers for each scope:
  - Global (user): top-level `mcpServers` in `~/.claude.json`
  - Project, local: `projects["<path>"].mcpServers` in `~/.claude.json`
  - Project, shared: `<project>/.mcp.json`
  - Desktop: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Add, edit, duplicate and delete servers with a form, or by pasting JSON (`{"name": {...}}`, `{"mcpServers": {...}}`, or a bare server object)
- Enable and disable servers without losing their settings
- Copy or move servers between scopes from the context menu
- See when a server is overridden by one with the same name in a higher-priority scope (local > project > user)
- Keep `env` and `headers` values masked, and get a warning before a plain secret goes into `.mcp.json`
- Register projects that only have a `.mcp.json` by entering their path

## How it keeps your files safe

Right before saving, the app reads the file again and replaces only the server entries you edited. Every other key, value, key order and whitespace in `~/.claude.json` stays byte-for-byte the same.

Claude Code writes to `~/.claude.json` often, and the app keeps those changes. When a file changes on disk, the app reloads it. If the change touches a server you are editing, the app asks which version to keep.

The app writes each file to a temporary file and renames it into place, so a save never leaves a half-written file. The original permissions (`0600`) carry over.

Before every save, the app copies the original file to its `backups/` folder and keeps the last 20 copies of each file.

Disabled user/local servers and the projects you register live in the app data folder (`~/Library/Application Support/dev.local.mcp-configure/` on macOS).

## Requirements

- macOS (Apple Silicon or Intel). Windows and Linux are not supported yet.
- [Node.js](https://nodejs.org/) and [pnpm](https://pnpm.io/)
- [Rust](https://www.rust-lang.org/tools/install) and the [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/)

## Download

[Releases](https://github.com/tominaga-h/claude-mcp-configure/releases) has two DMG files: `aarch64` for Apple Silicon Macs and `x64` for Intel Macs. The app is not signed or notarized, so macOS blocks it on first launch. After copying it to `/Applications`, clear the quarantine flag:

```bash
xattr -dr com.apple.quarantine /Applications/mcp-configure.app
```

## Getting started

```bash
pnpm install
```

```bash
pnpm tauri dev
```

To build the app bundle:

```bash
pnpm tauri build
```

The app is not signed or notarized.

### Working on a copy of `~/.claude.json`

During development, point the app at a copy so your real settings are never written to:

```bash
cp ~/.claude.json /tmp/claude.json
```

```bash
MCP_CONFIGURE_CLAUDE_JSON=/tmp/claude.json pnpm tauri dev
```

While this variable is set, the app also uses a separate app data folder. It reads the Claude Desktop config from the folder that holds the copy, unless you point `MCP_CONFIGURE_DESKTOP_CONFIG` at another file.

## Development

| Command | What it does |
|---|---|
| `pnpm test` | Unit tests (Vitest) |
| `pnpm build` | Type check and build the frontend |
| `cargo check --manifest-path src-tauri/Cargo.toml` | Check the Rust side |

Built with Tauri v2, React, TypeScript, Tailwind CSS, shadcn/ui, zustand and jsonc-parser.

The full specification (in Japanese) is in [SPEC.md](SPEC.md).

## License

[MIT](LICENSE)
