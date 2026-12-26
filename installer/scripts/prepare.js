// Prepares the installer build: copies the system into installer/system and makes the installer's version follow
// system/version.json, so the number cannot be forgotten: the installer only replaces the copy on a PC when its version
// is newer. Only files that git tracks are copied (node_modules is tracked too), without .github, test and installer:
// on a PC where hyadeOS has run, the project folder also holds that person's settings, session key and files.
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const { KEEP_FILES } = require("../main.js");

const SKIP = new Set([".github", "test", "installer"]); // top level only

function filesToBundle(repository) {
  let list;
  try { list = execFileSync("git", ["ls-files", "-z"], { cwd: repository, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }); }
  catch (error) { throw new Error(`the installer is built from a git checkout, with git installed: ${error.message}`); }
  return list.split("\0").filter(name => name && !SKIP.has(name.split("/")[0]));
}

// Second safety: whatever put it there, a file of a person or of a PC stops the build.
function privateFiles(folder, names = fs.readdirSync(folder, { recursive: true })) {
  return names.map(name => name.replace(/\\/g, "/")).filter(name => !name.startsWith("node_modules/")).filter(name => {
    const [first, second] = name.split("/");
    return KEEP_FILES.has(name) || first === "user-homes" || (first === "desktop" && second === "home") ||
      /\.user\.[^/]+$/.test(name) || /(^|\/)\.env$/.test(name) || /^desktop\/notes-db/.test(name);
  });
}

function prepare(repository, destination) {
  fs.rmSync(destination, { recursive: true, force: true });
  const files = filesToBundle(repository);
  for (const name of files) {
    const target = path.join(destination, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(repository, name), target);
  }
  const personal = privateFiles(destination);
  if (personal.length) throw new Error(`personal files must not go into the installer: ${personal.join(", ")}`);
  for (const required of ["server.js", "launcher.js", "preload.js", "boot.html", "package.json", "node_modules/express/package.json"]) {
    if (!fs.existsSync(path.join(destination, required))) throw new Error(`the system to bundle lacks ${required}`);
  }
  return files.length;
}

module.exports = { filesToBundle, privateFiles, prepare };

if (require.main === module) {
  const repository = path.resolve(__dirname, "..", "..");
  const installer = path.resolve(__dirname, "..");
  const destination = path.join(installer, "system");
  const count = prepare(repository, destination);
  const system = JSON.parse(fs.readFileSync(path.join(destination, "version.json"), "utf8"));
  if (!/^\d+\.\d+\.\d+$/.test(String(system.version))) throw new Error(`system/version.json has "${system.version}": a stable installer needs X.Y.Z`);
  const packagePath = path.join(installer, "package.json");
  const pkg = JSON.parse(fs.readFileSync(packagePath, "utf8"));
  pkg.version = system.version;
  fs.writeFileSync(packagePath, JSON.stringify(pkg, null, 2) + "\n");
  console.log(`system ${system.version} prepared: ${count} files copied to installer/system`);
}
