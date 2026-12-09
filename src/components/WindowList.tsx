import { Action, ActionPanel, Icon, Keyboard, List } from "@raycast/api";
import {
  breakFromWorkspace,
  closeWindow,
  focusWindow,
  joinWorkspace,
  moveToNextMonitor,
  useAeroData,
} from "../lib/bridge";
import { windowKeywords, windowSections, windowTitle } from "../lib/model";
import { WorkspaceList } from "./WorkspaceList";

interface Props {
  /** Only this workspace's windows (Show Windows); all windows when omitted. */
  workspace?: string;
  /** Adds a Show Workspaces action (the Windows command). */
  showWorkspacesAction?: boolean;
}

/** Windows grouped by workspace, used by the Windows command and pushed from Show Windows. */
export function WindowList({ workspace, showWorkspacesAction = false }: Props) {
  const { data, error, isLoading, reload } = useAeroData(workspace);
  const sections = data && !error ? windowSections(data) : [];
  const focused = data?.focused ?? "";

  return (
    <List isLoading={isLoading} searchBarPlaceholder="Search windows, apps, /workspace, monitors">
      {error ? (
        <List.EmptyView
          icon={Icon.Warning}
          title="Couldn't load windows"
          description={error.message}
          actions={
            <ActionPanel>
              <Action
                title="Retry"
                icon={Icon.ArrowClockwise}
                shortcut={Keyboard.Shortcut.Common.Refresh} // provisional shortcut
                onAction={reload}
              />
            </ActionPanel>
          }
        />
      ) : (
        !isLoading && sections.length === 0 && <List.EmptyView icon={Icon.AppWindow} title="No windows" />
      )}
      {sections.map((section) => (
        <List.Section
          key={section.workspace}
          title={section.focused ? `Workspace ${section.workspace} (focused)` : `Workspace ${section.workspace}`}
        >
          {section.windows.map((w) => {
            const id = w["window-id"];
            const inFocused = w.workspace === focused;
            return (
              <List.Item
                key={id}
                id={String(id)}
                title={windowTitle(w)}
                subtitle={w["app-name"]}
                accessories={[{ icon: Icon.Desktop, text: w["monitor-name"] }]}
                icon={{ fileIcon: w["app-bundle-path"] }}
                keywords={windowKeywords(w)}
                actions={
                  <ActionPanel>
                    <Action title="Focus Window" icon={Icon.Window} onAction={() => focusWindow(id)} />
                    <Action
                      title="Close Window"
                      icon={Icon.XMarkCircle}
                      shortcut={{ modifiers: ["cmd"], key: "return" }} // provisional shortcut
                      onAction={() => closeWindow(id)}
                    />
                    {inFocused ? (
                      <Action
                        title="Break from Current Workspace"
                        icon={Icon.Minus}
                        shortcut={{ modifiers: ["cmd"], key: "b" }}
                        onAction={() => breakFromWorkspace(id)}
                      />
                    ) : (
                      focused !== "" && (
                        <Action
                          title="Join Current Workspace"
                          icon={Icon.Plus}
                          shortcut={{ modifiers: ["cmd"], key: "j" }}
                          onAction={() => joinWorkspace(id, focused)}
                        />
                      )
                    )}
                    <Action
                      title="Move to Next Monitor"
                      icon={Icon.Monitor}
                      shortcut={{ modifiers: ["cmd"], key: "m" }} // untested: ⌘M may be taken by the host (macOS Minimize)
                      onAction={() => moveToNextMonitor(id)}
                    />
                    {showWorkspacesAction && (
                      <Action.Push
                        title="Show Workspaces"
                        icon={Icon.AppWindowGrid3x3}
                        shortcut={{ modifiers: ["cmd"], key: "s" }}
                        target={<WorkspaceList />}
                      />
                    )}
                  </ActionPanel>
                }
              />
            );
          })}
        </List.Section>
      ))}
    </List>
  );
}
