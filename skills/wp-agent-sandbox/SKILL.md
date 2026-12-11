---
name: wp-agent-sandbox
description: Spin up isolated, disposable WordPress environments for testing plugins/themes. Use whenever a task needs a running WordPress site to verify plugin or theme code — integration testing, browser verification, WP-CLI operations, REST API checks. Works per-worktree with Docker wp-env (authoritative), native host PHP + SQLite (no Docker, full WP-CLI), or WordPress Playground (quick checks).
---

# WP Agent Sandbox

`wp-agent-sandbox` is a globally installed CLI (source: https://github.com/eLearningWP/wp-agent-sandbox) that provides worktree-isolated WordPress environments. Each project/worktree gets its own independent WordPress install, database, and port — never attach to or reuse a shared LocalWP/production site.

Requirements (verify before use): Node.js >= 22.13, plus what the chosen provider needs — Docker running for `wp-env` (the default); host PHP with the `pdo_sqlite` and `zip` extensions for `native` (on `PATH`, or set `WP_AGENT_SANDBOX_PHP` to the binary). If the CLI is missing or outdated, (re)install with:

```sh
npm install --global github:eLearningWP/wp-agent-sandbox
```

## Choosing a provider

Pick with `defaults.provider` in the manifest or `--provider <name>` on any command.

| Provider | Use for | Limits |
|---|---|---|
| `wp-env` (default) | Authoritative checks: MySQL/MariaDB behavior, custom tables, multisite/network activation, WP-CLI, integration verification. | Needs Docker; first `up` pulls images and can take minutes. |
| `native` | No Docker available, or fast single-site work with full WP-CLI. Host PHP serves the official release with `php -S` on SQLite (WordPress's SQLite Database Integration). Starts in seconds once downloads are cached; database survives `stop`/`up`. | Not MySQL-equivalent (SQLite translates queries; some plugin SQL needs shims). Single-site only. Uses the host's PHP version (prints a note if it differs from `phpVersion`). Release versions only, no Git branches. `wordpress.plugins`/`themes` must be local paths or `.zip` URLs. |
| `playground` | Fastest ephemeral single-site browser or REST probe (PHP in WebAssembly, SQLite). | No WP-CLI (`wp` command unsupported), no multisite, non-authoritative. |

Confirm MySQL-specific or multisite behavior with `wp-env` (locally or in CI) before calling it done.

## Setup: project manifest

The project being tested needs a `wp-agent-sandbox.config.json` at its root (the CLI discovers it by walking upward from cwd). Minimal plugin example:

```json
{
  "name": "example",
  "project": {
    "type": "plugin",
    "slug": "example-plugin",
    "entrypoint": "example.php"
  },
  "defaults": {
    "provider": "wp-env",
    "profile": "minimal",
    "port": 8888
  },
  "wordpress": {
    "version": "latest",
    "phpVersion": "8.4"
  },
  "profiles": {
    "minimal": {
      "wpEnv": {
        "seed": [["plugin", "activate", "example-plugin"]],
        "verify": [["plugin", "is-active", "example-plugin"]]
      },
      "native": {
        "httpChecks": ["/wp-json/"]
      },
      "playground": {
        "blueprint": "sandbox/playground/minimal.blueprint.json",
        "httpChecks": ["/wp-json/"]
      }
    }
  }
}
```

Notes:
- `name`, `project`, `wordpress`, and at least one profile are REQUIRED — `check` fails without them.
- Default to the latest WordPress release; only pin a version (e.g. `"6.8"`) when the task requires testing a specific one. `wordpress.version` defaults to `"latest"` and `wordpress.phpVersion` defaults to `"8.4"` when omitted; `check` prints the configured versions and the release `"latest"` currently resolves to. A non-numeric value such as `"6.8-branch"` is treated as a `WordPress/WordPress` Git ref (wp-env only; `native` rejects it).
- Both wp-env and native install the official WordPress.org release package, so a sandbox matches a fresh install: recent default themes plus Hello Dolly and Akismet (inactive). Older default themes are NOT present — add one to `wordpress.themes` (e.g. `"https://downloads.wordpress.org/theme/twentytwentyone.zip"`) when a test needs it.
- `wordpress.config` sets `wp-config.php` constants: valid constant names with string, number, boolean or null values.
- The config `name` and `project.slug` identify the mounted plugin; `entrypoint` is the main plugin file relative to the project root.
- `verify` passes or fails on each command's exit code, so use commands that fail when the check fails: `plugin is-active` (not `plugin status`, which succeeds for an inactive plugin), or `eval` that calls `WP_CLI::error()`.
- `seed` entries are WP-CLI argument arrays run after install (activate plugins, set options, run idempotent PHP seed scripts, create users/content). `native.seed`/`native.verify` are used when set; otherwise native reuses `wpEnv.seed`/`wpEnv.verify`, so one WP-CLI list usually serves both.
- `httpChecks` (native and playground) are paths requested by `verify` after any WP-CLI checks; redirects are followed with cookies and a check passes only on a final 2xx.
- On native, changing `wordpress.version` replaces core files but keeps `wp-content` and the database.
- Extra plugins (e.g. Elementor): the simplest route is a seed command, `["plugin", "install", "elementor", "--activate"]`. `wordpress.plugins` entries are sources, not WordPress.org names: a local path, a `.zip` URL (e.g. `"https://downloads.wordpress.org/plugin/elementor.latest-stable.zip"`) or, on wp-env only, a GitHub `owner/repo`.
- Profiles can compose with `"extends": ["minimal"]`. Mandatory `prepare` entries (composer/npm builds) run on both `prepare` and `up`; entries marked `"optional": true` run only with `--prepare <id>`. Add `--force` to ignore `unlessPathExists` guards and rebuild after lockfile or source changes.

## Lifecycle commands

```sh
wp-agent-sandbox check                 # validate config, show resolved versions
wp-agent-sandbox prepare               # host-side prep only, never starts WP
wp-agent-sandbox up --json             # prepare + start; returns URL in JSON
wp-agent-sandbox status --json         # machine-readable state incl. URL
wp-agent-sandbox wp -- plugin list     # proxy any WP-CLI command (wp-env and native)
wp-agent-sandbox verify                # run the profile's verify commands / httpChecks
wp-agent-sandbox logs                  # provider logs
wp-agent-sandbox reset                 # wipe data, reinstall, reapply profile
wp-agent-sandbox stop                  # stop, keep data
wp-agent-sandbox destroy               # remove this worktree's sandbox state
```

If the project defines `sandbox:*` npm scripts or pins `wp-agent-sandbox` as a devDependency, run those (`npm run sandbox:up -- --profile <name> --json`, `npx wp-agent-sandbox …`) so you use the version the project was tested with; use the global CLI only when the project has neither.

`up` is safe to repeat: when the sandbox is already running with the same profile it returns the existing one. With a different profile it fails; run `reset --profile <name>` (wipes the data and applies that profile) or `destroy` first. Check `status --json` to reuse a running sandbox instead of starting another.

Add `--provider native` (or `playground`) to every command for a sandbox started with that provider. `--port <n>` sets the starting port; if it is taken, `up` moves to the next free one and reports the URL it actually used.

## Agent policy

- Prefer `wp-agent-sandbox` over ad-hoc `wp-env`/Docker/`php -S` setups for any WordPress testing.
- Start a provider (`up`) only when a task actually needs a running WordPress (integration or browser verification); use `prepare` alone for dependency setup.
- If Docker is not running or not installed, use `--provider native` rather than building a custom PHP environment.
- Use the URL from `status --json`/`up --json` with curl, HTTP tools, or a headless browser. Admin credentials are `admin` / `password` on wp-env and native.
- Use `wp-agent-sandbox wp -- <args>` for all WP-CLI needs (option reads, plugin activation, user creation). On wp-env the output is wrapped in wp-env status lines; when a script parses it, print a marker (`wp -- eval 'echo "RESULT=" . get_bloginfo( "version" ) . "\n";'`) and extract that line.
- Never delete or uninstall the plugin under test (`wp plugin delete|uninstall <slug>`, or Delete in wp-admin): the sandbox's copy is a link or mount of the worktree itself, so WordPress would delete the real source files. Deactivate it instead; use `reset` or `destroy` to start over.
- When a page or request fails or returns empty, read `wp-agent-sandbox logs` before guessing. On native, PHP errors go to WordPress's `debug.log` (included in `logs`) and are never shown on the page; on wp-env, `logs` shows the containers' output.
- Never run `up` from a generic workspace-start or checkout hook; hooks and CI should call `prepare` only.
- Sandbox state lives in `~/.cache/wp-agent-sandbox` (override with `WP_AGENT_SANDBOX_HOME`); native's downloads (WordPress, SQLite plugin, WP-CLI) are cached in its `cache/` folder and shared. It never touches LocalWP databases.
- Stop (`stop`) or clean up (`destroy`) the sandbox when the task is done; state is disposable and keyed to the worktree path.
