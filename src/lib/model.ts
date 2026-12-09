// Pure functions over the bridge's `data` output: filtering, grouping, sorting.

/** AeroSpace's placeholder for a window with no app bundle; such windows are dropped everywhere. */
export const NULL_APP_BUNDLE_PATH = "NULL-APP-BUNDLE-PATH";

export interface AeroWorkspace {
  workspace: string;
  "workspace-is-focused": boolean;
  "monitor-name": string;
}

export interface AeroWindow {
  "window-id": number;
  "window-title": string;
  "window-is-fullscreen": boolean;
  "app-name": string;
  "app-bundle-path": string;
  workspace: string;
  "workspace-is-focused": boolean;
  "monitor-name": string;
}

export interface AeroData {
  focused: string;
  workspaces: AeroWorkspace[];
  windows: AeroWindow[];
}

export interface WorkspaceRow {
  name: string;
  monitor: string;
  focused: boolean;
  apps: string[];
}

export interface WindowSection {
  workspace: string;
  focused: boolean;
  windows: AeroWindow[];
}

export function realWindows(windows: AeroWindow[]): AeroWindow[] {
  return windows.filter((w) => w["app-bundle-path"] !== NULL_APP_BUNDLE_PATH);
}

function groupByWorkspace(windows: AeroWindow[]): Map<string, AeroWindow[]> {
  const groups = new Map<string, AeroWindow[]>();
  for (const w of realWindows(windows)) {
    const group = groups.get(w.workspace);
    if (group) group.push(w);
    else groups.set(w.workspace, [w]);
  }
  return groups;
}

/** Workspaces that still have windows after filtering, in AeroSpace's order. */
export function workspaceRows(data: AeroData): WorkspaceRow[] {
  const groups = groupByWorkspace(data.windows);
  return data.workspaces.flatMap((ws) => {
    const windows = groups.get(ws.workspace);
    if (!windows?.length) return [];
    return [
      {
        name: ws.workspace,
        monitor: ws["monitor-name"],
        focused: ws.workspace === data.focused,
        apps: windows.map((w) => w["app-name"]),
      },
    ];
  });
}

/**
 * Windows grouped by workspace: the focused workspace first, then the rest in
 * AeroSpace's workspace order. Workspaces missing from `data.workspaces` (not
 * expected) go last, in the order their windows appear.
 */
export function windowSections(data: AeroData): WindowSection[] {
  const groups = groupByWorkspace(data.windows);
  const order = data.workspaces.map((ws) => ws.workspace).filter((name) => groups.has(name));
  for (const name of groups.keys()) {
    if (!order.includes(name)) order.push(name);
  }
  const sections = order.map((name) => ({
    workspace: name,
    focused: name === data.focused,
    windows: groups.get(name) ?? [],
  }));
  return [...sections.filter((s) => s.focused), ...sections.filter((s) => !s.focused)];
}

export function workspaceSubtitle(row: WorkspaceRow): string {
  return row.apps.join("  ∙  ");
}

export function workspaceKeywords(row: WorkspaceRow): string[] {
  return [...new Set([row.name, ...row.apps, row.monitor])];
}

export function windowTitle(w: AeroWindow): string {
  return w["window-is-fullscreen"] ? `􀱶 ${w["window-title"]}` : w["window-title"];
}

/** `/<workspace>` is Alfred's way of matching a workspace. */
export function windowKeywords(w: AeroWindow): string[] {
  return [w["app-name"], `/${w.workspace}`, w["monitor-name"]];
}
