import { Action, ActionPanel, Color, Icon, Keyboard, List } from "@raycast/api";
import { switchWorkspace, useAeroData } from "../lib/bridge";
import { workspaceKeywords, workspaceRows, workspaceSubtitle } from "../lib/model";
import { WindowList } from "./WindowList";

/** Non-empty workspaces, used by the Workspaces command and pushed from the window list. */
export function WorkspaceList() {
  const { data, error, isLoading, reload } = useAeroData();
  const rows = data && !error ? workspaceRows(data) : [];

  return (
    <List isLoading={isLoading} searchBarPlaceholder="Search workspaces, apps, monitors">
      {error ? (
        <List.EmptyView
          icon={Icon.Warning}
          title="Couldn't load workspaces"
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
        !isLoading && rows.length === 0 && <List.EmptyView icon={Icon.AppWindowGrid2x2} title="No workspaces with windows" />
      )}
      {rows.map((row) => (
        <List.Item
          key={row.name}
          id={row.name}
          title={row.name}
          subtitle={workspaceSubtitle(row)}
          accessories={[{ icon: Icon.Desktop, text: row.monitor }]}
          icon={row.focused ? { source: Icon.AppWindowGrid2x2, tintColor: Color.Blue } : Icon.AppWindowGrid2x2}
          keywords={workspaceKeywords(row)}
          actions={
            <ActionPanel>
              <Action
                title="Switch to Workspace"
                icon={Icon.ArrowRightCircle}
                onAction={() => switchWorkspace(row.name)}
              />
              <Action.Push
                title="Show Windows"
                icon={Icon.AppWindowList}
                shortcut={{ modifiers: ["cmd"], key: "return" }} // provisional shortcut
                target={<WindowList workspace={row.name} />}
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
