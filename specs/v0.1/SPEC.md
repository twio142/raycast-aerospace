# Raycast AeroSpace: Specification

A Raycast extension for switching AeroSpace workspaces and windows, ported from the aerospace part of the Alfred workflow "Swift Window Switcher" (`com.twio142.swift`, logic in `../aerospace-alfred/main.go`). It must work in both **Tinycast** and **Raycast**, so it uses only APIs that both hosts support (`../alfred-to-tinycast/RESEARCH.md` §1).

The extension is self-contained: it ships its own small Swift binary, built from source in this repo, that talks to the AeroSpace server over its Unix socket. Nothing outside this repo is used at build time or run time except AeroSpace itself and Apple's Command Line Tools (for `swiftc`). See [Why a native binary](#why-a-native-binary).

## Goals

- A straight port of the Alfred behaviour: list non-empty workspaces, list windows, and act on them (focus, close, join/break, move to next monitor).
- Workspace navigation (previous, next, next-or-new) as separate commands that can be bound to hotkeys.
- Opening a list should feel instant.

## Non-goals

- `restart` (kill and reopen AeroSpace). Dropped.
- Alfred's Large Type text (the window list of a workspace, the full window title). No equivalent in a straight port.
- The other parts of the Alfred workflow: running-apps filter, `EnumWindows` window switcher, Quit/Hide Applications file actions.
- New features beyond the Alfred version (detail pane, monitor filter, etc.).
- Choosing the final keyboard shortcuts. See [Shortcuts](#shortcuts).
- Shipping the binary to other machines (per-arch builds, signing). It's built locally for this Mac.

## Why a native binary

Tinycast can't open the socket itself (`net` fails when used, and AeroSpace's protocol is binary length-prefixed, not HTTP), so the extension has to spawn a process: either the `aerospace` CLI or its own socket client.

Measured with a probe extension in Tinycast (2026-12-09, two runs; the Go socket client was `aerospace-alfred` as a stand-in):

| | Run 1 | Run 2 |
| --- | --- | --- |
| `aerospace` CLI, the 3 calls a window list needs, in parallel | 65 ms | 79 ms |
| Go socket client, 1 spawn making 2 socket calls | 34 ms | 31 ms |
| Bare spawn (`/usr/bin/true`) | 4 ms | 6 ms |

Spawning is cheap in Tinycast. The CLI calls slow each other down when run in parallel: `list-windows --all` took 62–77 ms there against ~17 ms alone in a terminal (hyperfine), which suggests the AeroSpace server handles requests one at a time. A single process making its calls over the socket is about twice as fast.

**Why Swift rather than Go:** `swiftc` ships with Apple's Command Line Tools, which nearly every Mac developer has (installing `git` pulls them in); Go is a separate install. The Swift runtime is part of macOS, so the binary is small and starts in a few ms. The probe measured a Go client; the Swift client must match it (see [Before building the commands](#before-building-the-commands)).

## Platform rules

- TypeScript + React with `@raycast/api`; `@raycast/utils` hooks (`usePromise`) are allowed (RESEARCH §1).
- All AeroSpace access goes through the extension's own binary via `child_process.spawn`. The extension never calls the `aerospace` CLI and never opens a socket.
- The binary is located at `path.join(environment.assetsPath, "aerospace-bridge")`, never looked up on `PATH`.
- Read output on `close`, not `exit`. Don't use `child.pid` (always `0` in Tinycast).
- Every action that isn't the primary one gets an explicit `shortcut`. Tinycast doesn't assign ⌘↵ automatically, so the second action gets ⌘↵ explicitly.
- No state is expected to survive between runs; nothing is cached.

## The binary: `aerospace-bridge`

A single Swift file, `bridge/main.swift`, using only Foundation and Darwin (POSIX `socket`/`connect` with `sockaddr_un` for the Unix socket, `Codable` for JSON); no Swift package. Built with `swiftc -O` into `assets/aerospace-bridge` by the build script; the built file is not in git.

### Socket client

AeroSpace's socket is `/tmp/bobko.aerospace-<username>.sock`. Per command: connect, write `uint32(1)` (protocol version, little-endian), read the server's `uint32` version, write a length-prefixed (`uint32` LE) JSON request `{"args": [...], "stdin": "...", "windowId": null, "workspace": null}`, read a length-prefixed JSON answer `{"exitCode", "stdout", "stderr"}`. A non-zero `exitCode` is an error carrying `stderr`. Each connection has a 2 s deadline.

### Interface

Subcommands on argv. Success: exit 0. Failure: the message on stderr, exit 1.

| Subcommand | Does |
| --- | --- |
| `data [<ws>]` | Prints `{ focused, workspaces, windows }` as JSON (below). With `<ws>`, `windows` is only that workspace's. |
| `focus <window-id>` | `focus --window-id <id>` |
| `close <window-id>` | `close --window-id <id>` |
| `join <window-id> <ws>` | `move-node-to-workspace <ws> --window-id <id> --focus-follows-window` |
| `break <window-id>` | `focus --window-id <id>`; then `list-workspaces --monitor focused --empty --visible no` as stdin to `move-node-to-workspace --wrap-around --stdin --focus-follows-window next` |
| `next-monitor <window-id>` | `move-node-to-monitor --window-id <id> --wrap-around next` |
| `switch <ws>` | `workspace <ws>` |
| `prev`, `next` | `list-workspaces --monitor focused --empty no` as stdin to `workspace --wrap-around --stdin (prev \| next)` |
| `next-or-new` | `list-workspaces --monitor focused --empty no --visible no`; if that's empty, `list-workspaces --monitor focused --empty`, else `list-workspaces --monitor focused --empty no`; its output as stdin to `workspace --wrap-around --stdin next` |

### `data` output

Three socket calls in one process, printed with AeroSpace's own field names and no formatting:

- `focused`: `list-workspaces --focused`, trimmed.
- `workspaces`: `list-workspaces --monitor all --empty no --json --format '%{workspace}%{workspace-is-focused}%{monitor-name}'`
- `windows`: `list-windows (--all | --workspace <ws>) --json --format '%{window-id}%{window-title}%{window-is-fullscreen}%{app-name}%{app-bundle-path}%{workspace}%{workspace-is-focused}%{monitor-name}'`

```json
{
  "focused": "3",
  "workspaces": [{ "workspace": "1", "workspace-is-focused": false, "monitor-name": "Built-in Retina Display" }],
  "windows": [{ "window-id": 123, "window-title": "…", "window-is-fullscreen": false, "app-name": "…", "app-bundle-path": "/Applications/….app", "workspace": "1", "workspace-is-focused": false, "monitor-name": "…" }]
}
```

## Commands

### Workspaces (`view`)

One `List.Item` per non-empty workspace, in AeroSpace's order.

- **Title:** workspace name. **Subtitle:** app names of its windows, joined with `  ∙  `. **Accessory:** `Icon.Desktop` + monitor name.
- **Icon:** built-in `Icon.AppWindowGrid2x2`, tinted `Color.Blue` for the focused workspace.
- **Keywords:** workspace name, app names, monitor name.
- **Actions:** Switch to Workspace (primary, `switch`); Show Windows, which pushes the [window list](#window-list-pushed-view-not-a-command) scoped to this workspace.

### Windows (`view`)

The [window list](#window-list-pushed-view-not-a-command) for all windows, plus a Show Workspaces action that pushes the Workspaces list.

### Window list (pushed view, not a command)

Shared by the Windows command and Show Windows. One `data` call (`data <ws>` when scoped).

- **Sections:** one per workspace, the focused workspace first, then the rest in AeroSpace's order. The focused section's title marks it as focused. With a single-workspace scope there is one section.
- **Item title:** window title, prefixed with `􀱶 ` when full-screen (renders in Tinycast, verified by the probe). **Subtitle:** app name. **Accessory:** `Icon.Desktop` + monitor name.
- **Icon:** the app's icon, `{ fileIcon: app-bundle-path }` (works in Tinycast, verified by the probe).
- **Keywords:** app name, `/<workspace>` (Alfred's way of matching a workspace), monitor name.
- **Actions:**
  - Focus Window (primary, `focus`)
  - Close Window (`close`)
  - Join Current Workspace (`join <id> <focused>`), on windows not in the focused workspace; Break from Current Workspace (`break`), on windows in it
  - Move to Next Monitor (`next-monitor`)

### Previous Workspace, Next Workspace, Next or New Workspace (`no-view`)

Each runs `prev`, `next` or `next-or-new` and exits. Meant to be bound to hotkeys.

### After an action

Every action closes the main window (`closeMainWindow`), as Alfred did. On failure, show a failure toast with the binary's stderr instead.

Before closing, a successful action reloads every mounted list (including a parent under a pushed view). With Raycast's "Pop to Root Search" delayed (e.g. 5 s), reopening within that time shows the same mounted view without remounting, so it would otherwise show the state from before the action.

## Data handling in the extension

- Windows whose `app-bundle-path` is `NULL-APP-BUNDLE-PATH` are dropped everywhere, including from workspace subtitles. A workspace left with no windows is not listed.
- Grouping, sorting and filtering are pure functions in `src/lib/model.ts`.

## Error handling

- Binary missing or not executable (`ENOENT`/`EACCES`): failure toast saying to rebuild the extension. Guard with `fs.accessSync(bin, X_OK)` and `chmodSync(bin, 0o755)` if needed (Raycast has been known to drop `+x`, RESEARCH §5).
- AeroSpace not running or the binary exits non-zero: lists show an empty view with the stderr message and a Retry action; `no-view` commands show a failure toast.
- Each spawn has a watchdog timeout (3 s, above the binary's own 2 s socket deadline) that kills the child and reports a timeout.

## Shortcuts

Window list:

- Join Current Workspace: ⌘J
- Break from Current Workspace: ⌘B
- Move to Next Monitor: ⌘M (untested in Tinycast; ⌘M is macOS's Minimize and may be taken by the host)
- Show Workspaces (Windows command only): ⌘S

Still provisional: Close Window ⌘↵, Show Windows (Workspaces list) ⌘↵, Retry ⌘R. Constraints for the rest: avoid the keys reserved by either host (RESEARCH §2 "Reserved key bindings", including ⌘P in Tinycast); prefer `Keyboard.Shortcut.Common` where one matches; test every chosen shortcut in Tinycast, since only some are verified there.

## Project layout

```text
package.json            manifest: commands
bridge/
  main.swift            socket client + subcommands (Foundation + Darwin only)
assets/
  icon.png              extension icon: AeroSpace's app icon, 256×256 (largest size in its AppIcon.icns)
  aerospace-bridge      built binary, not in git
src/
  workspaces.tsx        Workspaces command
  windows.tsx           Windows command
  previous-workspace.ts no-view
  next-workspace.ts     no-view
  next-or-new-workspace.ts no-view
  components/
    WorkspaceList.tsx   Workspaces list (command and pushed)
    WindowList.tsx      window list (command and pushed)
  lib/
    bridge.ts           spawn wrapper, data and action calls (the only file that runs the binary)
    model.ts            pure functions: filtering, grouping, sorting
```

## Build and install

- Manifest `name`: `aerospace`, with an `author` field (required by `ray build`).
- Scripts: `"build:bridge": "swiftc -O bridge/main.swift -o assets/aerospace-bridge"`, `"build": "npm run build:bridge && ray build -e dist"`, `"dev": "npm run build:bridge && ray develop"`. The Swift build is called from `build` itself, not `prebuild` (pnpm skips `pre*` scripts, RESEARCH §4). Requires Apple's Command Line Tools.
- Tinycast: `npm run build`, then Settings → Extensions → Install from Raycast. Reinstall after every build, including changes to the binary.
- Raycast: `npm run dev`.

## Before building the commands

Done on 2026-12-09 with a probe extension (since deleted): `fileIcon` app icons and the `􀱶` glyph both render in Tinycast; load times are in [Why a native binary](#why-a-native-binary).

Still to check once `aerospace-bridge` is built: `hyperfine -N --warmup 3 'assets/aerospace-bridge data'` should be in line with the Go client's ~22 ms in a terminal, and the Workspaces/Windows lists should open as fast in Tinycast as the probe's Go run (~30–35 ms).
