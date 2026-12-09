import { previousWorkspace } from "./lib/bridge";

export default async function Command() {
  await previousWorkspace();
}
