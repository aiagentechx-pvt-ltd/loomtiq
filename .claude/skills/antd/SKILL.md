---
name: antd
description: >
  Use when the user's task involves Ant Design (antd) — writing antd components,
  debugging antd issues, querying antd APIs/props/tokens/demos, migrating between
  antd versions, or analyzing antd usage in a project. Triggers on antd-related
  code, imports from 'antd', or explicit antd questions.
allowed-tools:
  - Bash(pnpm antd info *)
  - Bash(pnpm antd doc *)
  - Bash(pnpm antd demo *)
  - Bash(pnpm antd token *)
  - Bash(pnpm antd semantic *)
  - Bash(pnpm antd list *)
  - Bash(pnpm antd changelog *)
  - Bash(pnpm antd usage *)
  - Bash(pnpm antd lint *)
  - Bash(pnpm antd env *)
  - Bash(pnpm antd doctor *)
---

# Ant Design CLI

Adapted from the `antd` skill in `ant-design/ant-design-cli` at tag `v6.6.8` (MIT).

`pnpm antd` runs `@ant-design/cli` at the antd version in the root `package.json` (6.7.2). It carries bundled antd metadata. The first run downloads the CLI and needs the network; after that, queries work offline. The version is pinned on purpose: ignore any "Update available" notice.

Every command below passes `--version 6.7.2`. Use the version in the root `package.json` if it has changed. Always pass `--format json` for output you can parse.

## This repo

- Product code imports `@loomtiq/ui`, never `antd`.
- Theme through the tokens in `platform/ui/src/theme/` and the `classNames` and `styles` semantic props (`pnpm antd semantic <Component> --version 6.7.2 --format json`). Never write `.ant-*` CSS.
- Read `platform/ui/DESIGN.md` before building a screen.

## Scenarios

### 1. Writing antd component code

Look up the API before writing any antd component code. Don't rely on memory.

```bash
# Props available
pnpm antd info Button --version 6.7.2 --format json

# A working demo as a starting point
pnpm antd demo Button basic --version 6.7.2 --format json

# Semantic classNames and styles for custom styling
pnpm antd semantic Button --version 6.7.2 --format json

# Component-level design tokens for theming
pnpm antd token Button --version 6.7.2 --format json

# Overall design language (design.md): colours, typography, spacing, radius, principles
pnpm antd design.md --version 6.7.2 --format json
```

**Workflow:** `info` → understand props → `demo` → grab a working example → write code.

### 2. Looking up full documentation

```bash
pnpm antd doc Table --version 6.7.2 --format json
```

### 3. Debugging antd issues

```bash
# Environment snapshot (system, deps, browsers, build tools)
pnpm antd env --version 6.7.2 --format json

# Diagnose project-level configuration issues
pnpm antd doctor --version 6.7.2 --format json

# Check that a prop exists in the installed version
pnpm antd info Select --version 6.7.2 --format json

# Find deprecated or incorrect usage
pnpm antd lint ./platform/ui/src --version 6.7.2 --format json
```

**Workflow:** `env` → `doctor` → `info --version` to verify the API against the installed version → `lint`.

### 4. Analysing antd usage

```bash
pnpm antd usage ./platform/ui/src --version 6.7.2 --format json
pnpm antd usage ./platform/ui/src --filter Form --version 6.7.2 --format json

# Specific rule categories
pnpm antd lint ./platform/ui/src --only deprecated --version 6.7.2 --format json
pnpm antd lint ./platform/ui/src --only a11y --version 6.7.2 --format json
pnpm antd lint ./platform/ui/src --only performance --version 6.7.2 --format json
```

### 5. Checking changelogs

```bash
# One version
pnpm antd changelog 6.6.0 --version 6.7.2 --format json

# A range (both ends inclusive)
pnpm antd changelog 6.5.0..6.7.2 --version 6.7.2 --format json
```

### 6. Exploring available components

```bash
pnpm antd list --version 6.7.2 --format json
```

## Global flags

| Flag                | Purpose                                             |
| ------------------- | --------------------------------------------------- |
| `--format <format>` | `json`, `text` or `markdown`. Prefer `json`.        |
| `--version <v>`     | The antd version to query. Always pass the repo's.  |
| `--lang zh`         | Chinese output (default `en`).                      |
| `--detail`          | Extra fields (description, since, deprecated, FAQ). |

## Key rules

1. **Always query before writing.** Don't guess antd APIs from memory. Run `pnpm antd info` first.
2. **Match the installed version.** Always pass `--version 6.7.2`, or the version in the root `package.json`.
3. **Use `--format json`.** Parse the output rather than matching text.
4. **Check before suggesting a version change.** Run `pnpm antd changelog <v1>..<v2>` before advising on an upgrade.
5. **Lint after changes.** After writing or changing antd code, run `pnpm antd lint` on the changed files.
