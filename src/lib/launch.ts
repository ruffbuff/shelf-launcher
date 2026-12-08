import { invoke } from "@tauri-apps/api/core";
import type { LaunchTarget } from "../types";

/** Source-neutral launch entry point. The backend owns source-specific details. */
export const launchGame = (target: LaunchTarget) => invoke("launch_game", { target });
export const epicAction = (appId: string, action: "install" | "uninstall" | "update") => invoke("epic_action", { appId, action });
