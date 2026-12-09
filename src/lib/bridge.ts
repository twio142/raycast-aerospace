// The only file that runs the `aerospace-bridge` binary.

import { closeMainWindow, environment, showToast, Toast } from "@raycast/api";
import { Buffer } from "buffer";
import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AeroData } from "./model";

/** Above the binary's own 2 s socket deadline. */
const TIMEOUT_MS = 3000;

export type BridgeErrorKind = "missing" | "failed" | "timeout";

export class BridgeError extends Error {
  constructor(
    readonly kind: BridgeErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "BridgeError";
  }
}

const MISSING_MESSAGE =
  "The aerospace-bridge binary is missing or not executable. Rebuild the extension (npm run build) and reinstall it.";

function binaryPath(): string {
  const bin = path.join(environment.assetsPath, "aerospace-bridge");
  try {
    fs.accessSync(bin, fs.constants.X_OK);
  } catch {
    // Raycast has been known to drop +x. If the file is missing, chmod fails
    // too and spawn reports ENOENT below.
    try {
      fs.chmodSync(bin, 0o755);
    } catch {
      // handled by spawn's error
    }
  }
  return bin;
}

function toBuffer(chunk: Buffer | string): Buffer {
  return typeof chunk === "string" ? Buffer.from(chunk) : chunk;
}

function run(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(binaryPath(), args);
    } catch (error) {
      reject(spawnError(error));
      return;
    }

    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout?.on("data", (chunk: Buffer | string) => stdout.push(toBuffer(chunk)));
    child.stderr?.on("data", (chunk: Buffer | string) => stderr.push(toBuffer(chunk)));

    timer = setTimeout(() => {
      settle(() => {
        child.kill();
        reject(new BridgeError("timeout", `AeroSpace didn't respond within ${TIMEOUT_MS / 1000} s.`));
      });
    }, TIMEOUT_MS);

    child.on("error", (error) => settle(() => reject(spawnError(error))));

    // Read output on close, not exit, so all of stdout has arrived.
    child.on("close", (code) =>
      settle(() => {
        if (code === 0) {
          resolve(Buffer.concat(stdout).toString("utf8"));
          return;
        }
        const message = Buffer.concat(stderr).toString("utf8").trim();
        reject(new BridgeError("failed", message || `aerospace-bridge exited with code ${code ?? "unknown"}.`));
      }),
    );
  });
}

function spawnError(error: unknown): BridgeError {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (code === "ENOENT" || code === "EACCES") return new BridgeError("missing", MISSING_MESSAGE);
  return new BridgeError("failed", error instanceof Error ? error.message : String(error));
}

function toBridgeError(error: unknown): BridgeError {
  return error instanceof BridgeError
    ? error
    : new BridgeError("failed", error instanceof Error ? error.message : String(error));
}

export async function getData(workspace?: string): Promise<AeroData> {
  const out = await run(workspace === undefined ? ["data"] : ["data", workspace]);
  try {
    return JSON.parse(out) as AeroData;
  } catch {
    throw new BridgeError("failed", "aerospace-bridge printed invalid JSON.");
  }
}

export async function showBridgeFailure(error: unknown): Promise<void> {
  const e = toBridgeError(error);
  await showToast({
    style: Toast.Style.Failure,
    title: e.kind === "missing" ? "Rebuild the extension" : "AeroSpace command failed",
    message: e.message,
  });
}

/**
 * Mounted lists' reload functions. With "pop to root search" delayed, the host keeps the view mounted and
 * shows it again on reopen without remounting, so every successful action must refresh the lists itself.
 */
const reloaders = new Set<() => void>();

/** Runs an action subcommand, refreshes mounted lists, then closes the main window; on failure shows a toast instead. */
async function perform(args: string[]): Promise<void> {
  try {
    await run(args);
    reloaders.forEach((reload) => reload());
    await closeMainWindow();
  } catch (error) {
    await showBridgeFailure(error);
  }
}

export const focusWindow = (id: number) => perform(["focus", String(id)]);
export const closeWindow = (id: number) => perform(["close", String(id)]);
export const joinWorkspace = (id: number, workspace: string) => perform(["join", String(id), workspace]);
export const breakFromWorkspace = (id: number) => perform(["break", String(id)]);
export const moveToNextMonitor = (id: number) => perform(["next-monitor", String(id)]);
export const switchWorkspace = (workspace: string) => perform(["switch", workspace]);
export const previousWorkspace = () => perform(["prev"]);
export const nextWorkspace = () => perform(["next"]);
export const nextOrNewWorkspace = () => perform(["next-or-new"]);

/** Loads `data` (scoped to one workspace when given) once per mount, with a reload for Retry. */
export function useAeroData(workspace?: string) {
  const [state, setState] = useState<{ data?: AeroData; error?: BridgeError; isLoading: boolean }>({
    isLoading: true,
  });
  const latest = useRef(0);

  const reload = useCallback(() => {
    const request = ++latest.current;
    setState((s) => ({ ...s, isLoading: true }));
    getData(workspace).then(
      (data) => {
        if (request === latest.current) setState({ data, isLoading: false });
      },
      (error: unknown) => {
        if (request !== latest.current) return;
        const e = toBridgeError(error);
        setState({ error: e, isLoading: false });
        if (e.kind === "missing") void showBridgeFailure(e);
      },
    );
  }, [workspace]);

  useEffect(reload, [reload]);

  useEffect(() => {
    reloaders.add(reload);
    return () => {
      reloaders.delete(reload);
    };
  }, [reload]);

  return { ...state, reload };
}
