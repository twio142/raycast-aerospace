import { nextOrNewWorkspace } from "./lib/bridge";

export default async function Command() {
  await nextOrNewWorkspace();
}
