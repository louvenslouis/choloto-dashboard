import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";

// Open tabs may still request a page from the previous lazy-loaded bundle.
const env = process.env;
if (
  env.GITHUB_ACTIONS !== "true" ||
  env.GITHUB_WORKFLOW !== "Deploy React Dashboard to GitHub Pages" ||
  env.VITE_BASE_PATH !== "/choloto-dashboard/"
) {
  process.exit(0);
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
if (git("rev-parse", "--is-shallow-repository") === "true") {
  git("fetch", "--no-tags", "--depth=2", "origin", env.GITHUB_SHA);
}
if (git("diff", "--name-only", "HEAD^", "HEAD", "--", "package-lock.json")) {
  console.warn("Skipping previous assets because dependencies changed.");
  process.exit(0);
}

const previous = mkdtempSync(join(env.RUNNER_TEMP, "dashboard-"));
const archive = join(previous, "previous.tar");
git("archive", "--output", archive, "HEAD^");
execFileSync("tar", ["-xf", archive, "-C", previous]);
symlinkSync(resolve("node_modules"), join(previous, "node_modules"), "dir");
execFileSync(resolve("node_modules/.bin/vite"), ["build"], {
  cwd: previous,
  stdio: "inherit",
});
cpSync(join(previous, "dist/assets"), "dist/assets", {
  recursive: true,
  force: false,
});
