// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const distDir = resolve(webDir, "dist");
const swPath = resolve(distDir, "sw.js");
const assetsDir = resolve(distDir, "assets");

if (existsSync(swPath) && existsSync(assetsDir)) {
  const entries = readdirSync(assetsDir)
    .filter((f) => f.endsWith(".js") || f.endsWith(".css"))
    .sort()
    .map((f) => `  "./assets/${f}",`);
  if (entries.length > 0) {
    const raw = readFileSync(swPath, "utf8");
    const next = raw.replace(
      '  "./apple-touch-icon.png",',
      `  "./apple-touch-icon.png",\n${entries.join("\n")}`,
    );
    writeFileSync(swPath, next, "utf8");
  }
}
