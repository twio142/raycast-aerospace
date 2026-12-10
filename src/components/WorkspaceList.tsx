import { Action, ActionPanel, Color, Icon, Keyboard, List } from "@raycast/api";
import { switchWorkspace, useAeroData } from "../lib/bridge";
import { workspaceKeywords, workspaceRows, workspaceSubtitle } from "../lib/model";
import { WindowList } from "./WindowList";

/** SF Symbol `rectangle.3.group`, rendered to a template PNG in assets/. */
const workspaceIcon = "rectangle.3.group.png";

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
        !isLoading && rows.length === 0 && <List.EmptyView icon={{ source: workspaceIcon, tintColor: Color.PrimaryText }} title="No workspaces with windows" />
      )}
      {rows.map((row) => (
        <List.Item
          key={row.name}
          id={row.name}
          title={row.name}
          subtitle={workspaceSubtitle(row)}
          accessories={[{ icon: Icon.Desktop, text: row.monitor }]}
          icon={{ source: workspaceIcon, tintColor: row.focused ? Color.Blue : Color.PrimaryText }}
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
