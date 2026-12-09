# Raycast Aerospace

Switch [AeroSpace](https://github.com/nikitabobko/AeroSpace) workspaces and windows from Raycast or Tinycast.

## Requirements

- AeroSpace, running
- Xcode Command Line Tools (`xcode-select --install`), for `swiftc`
- Node.js and npm

## Install

```sh
npm install
npm run build
```

- **Tinycast:** Settings → Extensions → Install from Raycast → AeroSpace. Reinstall after every build.
- **Raycast:** run `npm run dev` instead of `npm run build`.

## Commands

| Command | What it does |
| --- | --- |
| Workspaces | Lists workspaces that have windows. ↵ switches to one; ⌘↵ shows its windows. |
| Windows | Lists all windows, grouped by workspace, the focused one first. |
| Previous Workspace / Next Workspace | Cycles through workspaces with windows on the focused monitor. |
| Next or New Workspace | Goes to the next hidden workspace with windows; if there is none, to the first empty workspace. |

The last three have no window; assign them hotkeys in Raycast or Tinycast.

## Window actions

| Action | Shortcut |
| --- | --- |
| Focus Window | ↵ |
| Close Window | ⌘↵ |
| Join Current Workspace (window from another workspace) | ⌘J |
| Break from Current Workspace (move to an empty workspace) | ⌘B |
| Move to Next Monitor | ⌘M |
| Show Workspaces | ⌘S |

Type `/` followed by a workspace name to filter windows by workspace.
