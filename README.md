# WP Agent Sandbox

Worktree-isolated WordPress environments for coding agents and humans. A project supplies a declarative manifest and optional WordPress seed scripts; this CLI owns provider lifecycle, per-worktree state, machine-readable discovery, and cleanup.

The default provider uses Docker-backed `wp-env` with MariaDB. The optional Playground provider is intended for quick, non-authoritative single-site feedback when a project's compatibility checks pass.

## Status

This is a public source repository. The package remains marked private in `package.json` because it is installed from GitHub and is not currently published to npm.

## Requirements

- Node.js 22.13 or newer.
- Docker Desktop or Docker Engine for the `wp-env` provider.
- PHP with the `pdo_sqlite` and `zip` extensions for the `native` provider (on `PATH`, or set `WP_AGENT_SANDBOX_PHP` to the binary).
- Composer or any other host tools declared by the consuming project's preparation steps.

## Install

Install directly from the public GitHub repository:

```sh
npm install --global github:eLearningWP/wp-agent-sandbox
```

For a consuming project, prefer pinning an exact commit as a development dependency and exposing project-specific npm aliases.

For local engine development:

```sh
npm install
npm link
```

From a configured WordPress plugin worktree:

```sh
wp-agent-sandbox check
wp-agent-sandbox prepare
wp-agent-sandbox prepare --prepare browser-assets
wp-agent-sandbox up --profile minimal
wp-agent-sandbox status --json
wp-agent-sandbox wp -- plugin list
wp-agent-sandbox verify
wp-agent-sandbox stop
wp-agent-sandbox destroy
```

All commands are headless by default. The returned URL can be opened in a headed browser or used by Playwright/Chromium in headless mode.

The CLI never runs automatically on workspace startup, checkout, or dependency installation. `prepare` only runs host commands declared by the project; a provider environment is created only when `wp-agent-sandbox up` is explicitly invoked.

The same manifest can declare installed plugins/themes, WordPress and PHP versions, preparation commands, seed scripts, verification commands, demo content, users, options, and plugin-owned database state. The project owns that profile data; this repository owns only the portable lifecycle engine.

## Provider roles

- Use `wp-env` for authoritative database behavior, MySQL/MariaDB custom tables, multisite/network activation, WP-CLI, and integration verification. The generated runtime disables `wp-env`'s redundant tests environment, so each sandbox starts one development WordPress/PHP runtime and one database runtime.
- Use `native` where Docker is not available, or for fast single-site work with full WP-CLI: the host's PHP serves the official WordPress release package with PHP's built-in web server, on SQLite through WordPress's SQLite Database Integration plugin. It runs on a server without Docker or root, starts in seconds once downloads are cached, and keeps its database between `stop` and `up`. It is not MySQL-equivalent (SQLite translates MySQL queries, and some plugin SQL needs compatibility shims), runs single-site only, and uses whatever PHP version the host has. Confirm MySQL-specific behavior with `wp-env`, for example in CI.
- Use Playground for a faster ephemeral, single-site SQLite browser or REST compatibility probe. WordPress Playground cannot run multisite on custom ports, so per-agent multisite validation remains a Docker responsibility.
- Neither provider reads or changes an existing LocalWP database. A consuming worktree is mounted as code into a new WordPress installation whose state is keyed by the worktree's canonical path.

## Project manifest

Place `wp-agent-sandbox.config.json` at the consuming project root. The CLI discovers it by walking upward from the current directory.

```json
{
  "$schema": "/path/to/wp-agent-sandbox/schema/config.schema.json",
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
    "phpVersion": "8.4",
    "multisite": true
  },
  "prepare": [
    {
      "id": "composer",
      "command": ["composer", "install", "--no-interaction"],
      "unlessPathExists": "vendor/autoload.php"
    }
  ],
  "profiles": {
    "minimal": {
      "wpEnv": {
        "seed": [["plugin", "activate", "example-plugin", "--network"]],
        "verify": [["plugin", "is-active", "example-plugin"]]
      },
      "playground": {
        "blueprint": "sandbox/playground/minimal.blueprint.json",
        "httpChecks": ["/wp-json/"]
      }
    }
  }
}
```

`wordpress.version` is optional and defaults to `"latest"`, which installs the newest stable WordPress release in both providers. For wp-env the CLI resolves `"latest"` through the WordPress.org version API and installs the official release package (`downloads.wordpress.org/release/wordpress-<version>.zip`), the same files a real site gets. Default to the latest release; pin a version such as `"6.8"` only when a task requires testing a specific release. A value that is not a release number, such as `"6.8-branch"`, is used as a `WordPress/WordPress` Git ref. `wordpress.phpVersion` is also optional and defaults to `"8.4"`. `wp-agent-sandbox check` reports the configured WordPress and PHP versions, and for `"latest"` the release it currently resolves to (or `null` when WordPress.org cannot be reached).

Because the release package is used, a sandbox has the same bundled themes and plugins as a fresh install: the recent default themes plus Hello Dolly and Akismet (inactive). Older default themes are not installed; list one in `wordpress.themes` when a test needs it, for example `"https://downloads.wordpress.org/theme/twentytwentyone.zip"`.

Native profiles use `native.seed` and `native.verify` (WP-CLI argument arrays) when present and otherwise reuse `wpEnv.seed` and `wpEnv.verify`, so one list of WP-CLI commands serves both providers. `native.httpChecks` are paths requested after the WP-CLI checks. For `wordpress.plugins` and `wordpress.themes` the native provider supports local paths (linked) and `.zip` URLs (downloaded); wp-env's GitHub sources need wp-env. Native installs release numbers only (a Git branch such as `"6.8-branch"` needs wp-env); changing `wordpress.version` replaces core files and keeps `wp-content` (uploads, installed plugins and themes) and the database. `wordpress.config` values must be strings, numbers, booleans or null. Downloads (WordPress, the SQLite plugin, WP-CLI) are cached in the state home's `cache/` folder and shared between sandboxes.

Playground `httpChecks` are paths requested by `verify`. Redirects are followed with their cookies (Playground's auto-login answers the first request with one), and a check passes only when the final response is 2xx.

Preparation entries marked `"optional": true` run only when selected with `--prepare <id>`. Profiles can compose other profiles with `"extends": ["minimal"]`. Seed commands are ordinary WP-CLI argument arrays, so they can run idempotent project-owned PHP scripts that create plugin tables, options, users, settings, and demo content.

`prepare` and `up` both run mandatory preparation. Use `--force` with either command to ignore `unlessPathExists` guards and rerun selected preparation after dependency-lock or source changes.

## Agent skill

[`skills/wp-agent-sandbox/SKILL.md`](skills/wp-agent-sandbox/SKILL.md) is an agent skill that teaches coding agents when and how to use the CLI: choosing a provider, writing the manifest, the lifecycle commands, and cleanup. The global install includes it, so the skill always matches the installed CLI. Link it once per machine into the shared skills folder that Codex, Cursor and other agents read, and from there into Claude Code's folder:

```sh
npm install --global github:eLearningWP/wp-agent-sandbox
mkdir -p ~/.agents/skills ~/.claude/skills
ln -sfn "$(npm root -g)/wp-agent-sandbox/skills/wp-agent-sandbox" ~/.agents/skills/wp-agent-sandbox
ln -sfn ~/.agents/skills/wp-agent-sandbox ~/.claude/skills/wp-agent-sandbox
```

Reinstalling the CLI updates the skill in place. The global folder belongs to the active Node version, so after switching Node versions (for example with nvm), reinstall the CLI and run the first `ln` again; otherwise the link keeps pointing at the old version, and breaks if that version is removed. If `~/.agents/skills/wp-agent-sandbox` already exists as a folder (an older hand-installed copy), move it aside first; `ln -sfn` does not replace a folder.

Update the skill in the same pull request as any CLI change that alters commands, options, defaults or provider behavior.

## Integrating a project

1. Pin an exact public commit as a development dependency; an HTTPS archive works on cloud agents without GitHub SSH credentials.
2. Commit `wp-agent-sandbox.config.json` with the project's versions, preparation, profiles, seeds, and verification commands.
3. Add short package aliases such as `sandbox:prepare`, `sandbox:up`, `sandbox:status`, `sandbox:verify`, and `sandbox:destroy`.
4. Add a concise section to `AGENTS.md` (and equivalent Cursor/Claude instructions if needed) that says when to use preparation only, when Docker is authoritative, which profiles exist, how to discover URLs, and how to stop or destroy state.

Example project scripts:

```json
{
  "scripts": {
    "sandbox:prepare": "wp-agent-sandbox prepare",
    "sandbox:up": "wp-agent-sandbox up",
    "sandbox:status": "wp-agent-sandbox status --json",
    "sandbox:verify": "wp-agent-sandbox verify",
    "sandbox:destroy": "wp-agent-sandbox destroy"
  }
}
```

Suggested `AGENTS.md` policy:

```md
- Run `npm install` once in a fresh worktree to install the pinned CLI.
- Use `npm run sandbox:prepare` for code dependencies only; add `-- --prepare browser-assets` when built UI assets are needed.
- Start WordPress only for integration or browser verification with `npm run sandbox:up -- --profile <profile> --json`.
- Use the returned URL with HTTP tools or a headless browser, then stop or destroy the sandbox promptly.
- Never point sandbox commands at the shared LocalWP site or database.
```

### Hooks and actions

A worktree-creation hook may explicitly run:

```sh
npm install
npm run sandbox:prepare -- --prepare browser-assets
```

For a post-change action that must rebuild even when outputs already exist:

```sh
npm run sandbox:prepare -- --prepare browser-assets --force
```

Neither command starts WordPress. Do not put `sandbox:up` in a generic workspace-start hook; start providers only when a task actually needs integration or browser verification.

The same preparation-only boundary works in a CI action:

```yaml
- run: npm ci
- run: npm run sandbox:prepare -- --prepare browser-assets
```

Add `sandbox:up`, verification, and teardown only to jobs that need WordPress integration. Unit, lint, and build jobs do not need Docker or a WordPress provider.

Preparation and provider mutations are protected by a worktree-scoped stale-safe lock, and lifecycle state is replaced atomically. Concurrent hooks or agents therefore serialize rather than running Composer, npm, or provider mutations over each other.

### Shared LocalWP workflows

If the acceptance target is the isolated sandbox, this workflow replaces branch-detach, build-copy, and restore-main scripts: the worktree's own code and generated assets are mounted directly. A separate `verify-branch`/`restore-main` workflow is still useful only when a check explicitly depends on LocalWP-specific web-server, certificate, mail, or host configuration.

## State and isolation

State defaults to `$XDG_CACHE_HOME/wp-agent-sandbox` or `~/.cache/wp-agent-sandbox`. Set `WP_AGENT_SANDBOX_HOME` to override it. The canonical project/worktree path is hashed into the sandbox identity, so two Git worktrees receive independent providers, ports, and databases.

Provider images and package-manager download caches may be shared. WordPress databases and lifecycle state are never shared between worktrees.
