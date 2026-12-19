const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync(`${__dirname}/open-in.js`, "utf8").replace(/^import .*;\r?\n/gm, "").replace(/^export /gm, "");
function load({ platform = "macos", previous, checking = false, exec = async () => ({ code: 0, stdout: "", stderr: "" }) } = {}) {
  const calls = [], context = vm.createContext({
    checking: () => checking,
    t3OpenInTargets: previous,
    window: () => ({ platform }),
    exec: async (command, args) => { calls.push([command, [...args]]); return exec(command, args); },
  });
  vm.runInContext(source, context);
  return { calls, context };
}
const seen = (calls) => JSON.parse(JSON.stringify(calls.at(-1)));

(async () => {
  const expected = ["Cursor", "Trae", "Kiro", "Visual Studio Code", "Visual Studio Code - Insiders", "VSCodium", "Zed", "Antigravity", "IntelliJ IDEA", "Aqua", "CLion", "DataGrip", "DataSpell", "GoLand", "PhpStorm", "PyCharm", "Rider", "RubyMine", "RustRover", "WebStorm"];
  const installed = new Set([...expected, "Sublime Text", "Xcode", "TextEdit"]);
  const mac = load({ previous: Promise.resolve(["Finder", "Visual Studio Code"]), exec: async (command, args) => ({
    code: command === "open" && args[0] === "-Ra" && !installed.has(args[1]) ? 1 : 0, stderr: "",
  }) });
  const targets = await mac.context.installedTargets();
  assert.deepEqual(Array.from(targets), ["Finder", ...expected], "all T3 editor candidates are discovered, including VSCodium; no T3-external app or stale four-editor cache");
  const count = mac.calls.length;
  assert.deepEqual(Array.from(vm.runInContext("knownTargets()", mac.context)), ["Finder", ...expected], "persistent views can read completed metadata without a new native task or probe");
  await mac.context.installedTargets();
  assert.equal(mac.calls.length, count, "Files, Details and Review reuse one asynchronous discovery per run");
  const path = '/tmp/a "quoted"; $(no-command)\nfile';
  assert.equal(await mac.context.openTarget("VSCodium", path), "VSCodium");
  assert.deepEqual(seen(mac.calls), ["open", ["-a", "VSCodium", "--", path]], "launch uses literal argv, never a shell");
  assert.equal(await mac.context.openTarget("VSCodium", path, () => false), null);
  assert.equal(mac.calls.length, count + 2, "invalidated sources do not launch or probe");
  const missing = load({ exec: async (command, args) => ({ code: command === "open" && args[0] === "-Ra" ? 1 : 0, stderr: "" }) });
  assert.equal(await missing.context.openTarget("VSCodium", path), "Finder");
  assert.deepEqual(seen(missing.calls), ["open", ["--", path]], "uninstalled editor falls back to Finder");
  assert.equal(await mac.context.revealPath(path), true);
  assert.deepEqual(seen(mac.calls), ["open", ["-R", "--", path]], "macOS reveals with Finder's open -R");

  const linux = load({ platform: "linux", exec: async (command, args) => {
    if (command === "sh" && args[1].startsWith("for c in")) return { code: 0, stdout: "code\nzed\n", stderr: "" };
    if (command === "sh" && args[1].startsWith('command -v "$1"')) return { code: args[3] === "code" || args[3] === "zed" ? 0 : 1, stdout: "", stderr: "" };
    return { code: 0, stdout: "", stderr: "" };
  } });
  const linuxTargets = await linux.context.installedTargets();
  assert.deepEqual(Array.from(linuxTargets), ["File Manager", "Visual Studio Code", "Zed"], "Linux lists the default file manager and editors found in PATH in one probe");
  assert.equal(linux.calls.length, 1, "Linux probes PATH once, not once per editor");
  assert.equal(await linux.context.openTarget("Zed", path), "Zed");
  assert.deepEqual(seen(linux.calls), ["zed", [path]], "Linux launches an installed editor's CLI with the literal path");
  assert.equal(await linux.context.openTarget("File Manager", path), "File Manager");
  assert.deepEqual(seen(linux.calls), ["xdg-open", [path]], "Linux's default target opens with xdg-open");
  assert.equal(await linux.context.openTarget("Finder", path), "File Manager", "a stale macOS target falls back to the platform file manager");
  assert.deepEqual(seen(linux.calls), ["xdg-open", [path]]);
  const stale = load({ platform: "linux", previous: { version: 3, names: ["File Manager", "Zed"], promise: Promise.resolve(["File Manager", "Zed"]) }, exec: async (command, args) => ({
    code: command === "sh" && args[1].startsWith('command -v "$1"') ? 1 : 0, stdout: "",
  }) });
  assert.equal(await stale.context.openTarget("Zed", path), "File Manager", "an editor removed since the probe falls back");
  assert.deepEqual(seen(stale.calls), ["xdg-open", [path]]);
  assert.equal(vm.runInContext("knownTargets()", stale.context), null, "the stale editor list is dropped");
  const reveal = "/tmp/a folder/file name.js";
  assert.equal(await linux.context.revealPath(reveal), true);
  assert.deepEqual(seen(linux.calls), ["xdg-open", ["/tmp/a folder"]], "Linux reveals by opening the containing folder in the default file manager");
  await linux.context.revealPath("/file.js");
  assert.deepEqual(seen(linux.calls), ["xdg-open", ["/"]], "a file directly under / opens /");
  await linux.context.revealPath("file.js");
  assert.deepEqual(seen(linux.calls), ["xdg-open", ["."]], "a relative file opens .");
  const beforeReveal = linux.calls.length;
  assert.equal(await linux.context.revealPath(reveal, () => false), null);
  assert.equal(linux.calls.length, beforeReveal, "an invalidated reveal opens nothing");

  const windows = load({ platform: "windows", exec: async () => ({ code: 1, stdout: "", stderr: "explorer exit" }) });
  assert.deepEqual(Array.from(await windows.context.installedTargets()), ["File Explorer"], "Windows lists its file manager");
  assert.equal(await windows.context.openTarget("Zed", "C:/Users/Me/Proj"), "File Explorer");
  assert.deepEqual(seen(windows.calls), ["explorer", ["C:\\Users\\Me\\Proj"]], "Windows opens with Explorer even when it reports a nonzero status");
  assert.equal(await windows.context.revealPath("C:/Users/Me/Proj/a.txt"), true);
  assert.deepEqual(seen(windows.calls), ["explorer", ["/select,C:\\Users\\Me\\Proj\\a.txt"]], "Windows reveals with Explorer's /select,");

  const checking = load({ platform: "linux", checking: true, exec: async () => { throw new Error("checking must not execute"); } });
  assert.deepEqual(Array.from(await checking.context.installedTargets()), ["File Manager"], "checking lists the platform's default target");
  assert.equal(checking.calls.length, 0, "checking sends no process");
  console.log("ok: T3 installed editors, versioned asynchronous discovery, platform file managers, literal launch and source invalidation");
})().catch(e => { console.error(e); process.exitCode = 1; });
