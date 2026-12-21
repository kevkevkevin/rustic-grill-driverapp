import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

// Use the same Node runtime as this script, including on Windows where the
// global npm shim can otherwise select an older adjacent node.exe.
if (Number(process.versions.node.split(".")[0]) < 22) {
  throw new Error("Install this project with Node 22.19 or newer.");
}
const cli = process.env.npm_execpath;
if (!cli) throw new Error("Run through npm run install:ci.");
const result = spawnSync(process.execPath, [cli, existsSync("package-lock.json") ? "ci" : "install"], { stdio: "inherit" });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
