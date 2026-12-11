# AGENTS.md

This repository provides reusable WordPress sandbox orchestration. Keep provider lifecycle generic; consuming projects own their plugins, themes, settings, content, and verification profiles.

## Principles

- Worktree isolation is the primary contract: never attach to or mutate an unrelated WordPress installation.
- Docker `wp-env` with MariaDB is authoritative. `native` (host PHP + SQLite) and Playground are Docker-free providers and must not be represented as MySQL-equivalent.
- All lifecycle commands must work without a graphical desktop and expose machine-readable status.
- Preparation must remain independently invokable and must never imply provider startup.
- Use argument-array process spawning; do not pass project configuration through a shell.
- State is disposable and keyed by canonical project path. Cleanup must affect only the selected sandbox.
- Serialize worktree mutations and replace state atomically so hooks and parallel agents cannot race.
- Keep the dependency surface small and pin provider packages exactly.
- Keep `skills/wp-agent-sandbox/SKILL.md` in step with the CLI: update it in the same change as any command, option, default or provider behavior change.

## Verification

Run:

```sh
npm test
npm run lint
```

Provider changes also require a real smoke test against an example consuming project before release. `examples/minimal-plugin` is that project: the `Provider smoke test` workflow starts, verifies and destroys it with each provider on pull requests that touch the engine, and can be run manually.
