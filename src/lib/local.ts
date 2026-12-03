import { invoke } from "@tauri-apps/api/core";
import type { LocalGame } from "../types";

export const addLocalGame = (name: string, path: string, args: string, workingDir?: string) =>
  invoke("add_local_game", { name, path, args, workingDir });

export const removeLocalGame = (id: number) => invoke("remove_local_game", { id });
export const pickLocalFolder = () => invoke<string | null>("pick_local_folder");
export const scanLocalFolder = (path: string) => invoke<LocalGame[]>("scan_local_folder", { path });
