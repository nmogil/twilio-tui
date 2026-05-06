import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

export interface AudioConfig {
  inputDevice?: string;
  outputDevice?: string;
}

export interface AppConfig {
  audio?: AudioConfig;
}

const CONFIG_DIR = join(homedir(), ".twilio-tui");
const CONFIG_PATH = join(CONFIG_DIR, "config.json");

export function loadConfig(): AppConfig {
  try {
    const raw = readFileSync(CONFIG_PATH, "utf-8");
    return JSON.parse(raw) as AppConfig;
  } catch {
    return {};
  }
}

export function saveConfig(config: AppConfig): void {
  mkdirSync(CONFIG_DIR, { recursive: true });
  writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + "\n");
}
