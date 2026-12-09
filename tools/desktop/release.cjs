#!/usr/bin/env node
/**
 * Builds the desktop app's two builds and (with --publish) puts them on a server the app updates from (frontend/electron/updater.cjs).
 *
 *   node tools/desktop/release.cjs [--bump] [--channels main,legacy] [--notes "What changed"] [--publish http://122.180.242.125:3000]
 *        [--skip-next] (the app's pages as last built) [--reuse] (builds of this version already made are sent as they are)
 *
 *   main    current Electron (frontend/node_modules/electron), macOS 12 Monterey and later
 *   legacy  Electron 32.3.3, macOS 10.15 Catalina and 11 Big Sur
 *
 * Both universal (Intel and Apple Silicon), each as a .dmg (first install, the download page) and a .zip (updates). The version is
 * frontend/package.json's (--bump adds one to its last number first). Per build, latest.json lists the files with their SHA-512 and is
 * signed with the release key, ~/.cb-studio/release-key.pem (Ed25519; made once, keep a copy: without it, installed apps take no more
 * updates). --publish sends the files to the server's /api/desktop/publish with the token in ~/.cb-studio/release-token (the same
 * text as the server's backend/desktop-release-token). Without --publish the files are only built, in frontend/dist/release/.
 */
const { execFileSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = path.resolve(__dirname, "../..");
const front = path.join(root, "frontend");
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback = "") => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const channels = option("--channels", "main,legacy").split(",").map((c) => c.trim()).filter(Boolean);
const notes = option("--notes", "");
const server = option("--publish", "").replace(/\/$/, "");
const keyFile = path.join(os.homedir(), ".cb-studio", "release-key.pem");
const tokenFile = path.join(os.homedir(), ".cb-studio", "release-token");

const CHANNELS = {
  main: { electronVersion: require(path.join(front, "node_modules/electron/package.json")).version, minimumSystemVersion: "12.0", label: "macOS-12-and-later" },
  legacy: { electronVersion: "32.3.3", minimumSystemVersion: "10.15", label: "macOS-10.15-and-later" },
};
for (const c of channels) if (!CHANNELS[c]) throw new Error(`Unknown channel ${c} (main, legacy)`);
if (!fs.existsSync(keyFile)) throw new Error(`The release key ${keyFile} is missing (it signs every update the apps accept)`);
const sh = (cmd, cmdArgs, env = {}) => execFileSync(cmd, cmdArgs, { cwd: front, stdio: "inherit", env: { ...process.env, ...env } });

// ---- The version.
const pkgFile = path.join(front, "package.json");
const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
if (flag("--bump")) {
  const parts = pkg.version.split(".").map(Number);
  parts[parts.length - 1] += 1;
  pkg.version = parts.join(".");
  fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);
}
const version = pkg.version;
console.log(`CharacterBazaar Studio ${version}: ${channels.join(" + ")}${server ? `, published to ${server}` : ""}`);

// ---- The app's pages (Next standalone), once for both builds: the desktop app's own API, no Django (build-dmg-universal.sh).
if (!flag("--skip-next")) {
  // Parked beside the project (the same drive: a folder cannot be renamed onto another drive), outside what Next traces.
  const dist = path.join(front, "dist"), held = fs.mkdtempSync(path.join(root, ".cb-dist-hold-"));
  if (fs.existsSync(dist)) fs.renameSync(dist, path.join(held, "dist")); // its files would be traced into the app
  try {
    fs.rmSync(path.join(front, ".next/standalone"), { recursive: true, force: true });
    sh("npm", ["run", "build"], { CB_BACKEND_ORIGIN: "", CB_AI_ORIGIN: "" });
    const s = path.join(front, ".next/standalone");
    fs.rmSync(path.join(s, "public"), { recursive: true, force: true });
    fs.rmSync(path.join(s, ".next/static"), { recursive: true, force: true });
    fs.cpSync(path.join(front, "public"), path.join(s, "public"), { recursive: true });
    fs.cpSync(path.join(front, ".next/static"), path.join(s, ".next/static"), { recursive: true });
    fs.rmSync(path.join(s, "node_modules/next"), { recursive: true, force: true });
    fs.cpSync(path.join(front, "node_modules/next"), path.join(s, "node_modules/next"), { recursive: true });
  } finally {
    if (fs.existsSync(path.join(held, "dist"))) { fs.rmSync(dist, { recursive: true, force: true }); fs.renameSync(path.join(held, "dist"), dist); }
    fs.rmSync(held, { recursive: true, force: true });
    try { execFileSync("git", ["checkout", "--", "next-env.d.ts"], { cwd: front, stdio: "ignore" }); } catch (_) { /* not changed */ }
  }
}

// ---- Each build: a .dmg and a .zip, then latest.json, signed.
const sha512 = (file) => crypto.createHash("sha512").update(fs.readFileSync(file)).digest("hex");
const made = {};
for (const channel of channels) {
  const c = CHANNELS[channel];
  const out = path.join(front, "dist/release", version, channel);
  // --reuse: a build of this version already made (a run stopped by something else) is used as it is.
  if (flag("--reuse") && fs.existsSync(path.join(out, "latest.json.sig"))) {
    const files = fs.readdirSync(out);
    made[channel] = { out, files: [files.find((f) => f.endsWith(".dmg")), files.find((f) => f.endsWith(".zip")), "latest.json.sig", "latest.json"] };
    console.log(`${channel}: the ${version} build already made is used`);
    continue;
  }
  fs.rmSync(out, { recursive: true, force: true });
  const config = {
    ...pkg.build,
    electronVersion: c.electronVersion,
    directories: { output: path.relative(front, out) },
    // The .zip (updates) takes the Mac name, the .dmg (first install) its own.
    mac: { ...pkg.build.mac, minimumSystemVersion: c.minimumSystemVersion, target: [{ target: "dmg", arch: ["universal"] }, { target: "zip", arch: ["universal"] }],
      artifactName: `CharacterBazaar-Studio-\${version}-${channel}-update-universal.\${ext}` },
    dmg: { ...pkg.build.dmg, artifactName: `CharacterBazaar-Studio-\${version}-${c.label}-universal.\${ext}` },
  };
  const configFile = path.join(os.tmpdir(), `cb-builder-${channel}.json`);
  fs.writeFileSync(configFile, JSON.stringify(config, null, 2));
  console.log(`\nBuilding the ${channel} build (Electron ${c.electronVersion}, macOS ${c.minimumSystemVersion} and later)…`);
  sh("npx", ["electron-builder", "--mac", "--universal", "--config", configFile, "--publish", "never"], { CSC_IDENTITY_AUTO_DISCOVERY: "false" });
  // Only the .dmg, the .zip and latest.json are kept: the unpacked apps (mac-universal/ …) would be read as project source.
  for (const name of fs.readdirSync(out)) if (fs.statSync(path.join(out, name)).isDirectory()) fs.rmSync(path.join(out, name), { recursive: true, force: true });
  const files = fs.readdirSync(out);
  const zip = files.find((f) => f.endsWith(".zip") && f.includes(`-${version}-`));
  const dmg = files.find((f) => f.endsWith(".dmg") && f.includes(`-${version}-`));
  if (!zip || !dmg) throw new Error(`The ${channel} build made no .zip / .dmg in ${out}`);
  const entry = (name) => ({ url: name, sha512: sha512(path.join(out, name)), size: fs.statSync(path.join(out, name)).size });
  const manifest = { version, channel, date: new Date().toISOString(), minimumSystemVersion: c.minimumSystemVersion, electron: c.electronVersion, notes, zip: entry(zip), dmg: entry(dmg) };
  const body = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(path.join(out, "latest.json"), body);
  fs.writeFileSync(path.join(out, "latest.json.sig"), crypto.sign(null, body, fs.readFileSync(keyFile)).toString("base64"));
  made[channel] = { out, files: [dmg, zip, "latest.json.sig", "latest.json"] };
  console.log(`${channel}: ${dmg} (${(manifest.dmg.size / 1e6).toFixed(0)} MB), ${zip} (${(manifest.zip.size / 1e6).toFixed(0)} MB)`);
}

// ---- Publish: the app's files first, latest.json last.
(async () => {
  if (!server) { console.log(`\nBuilt in frontend/dist/release/${version}/ (not published: add --publish <server>).`); return; }
  const token = (process.env.CB_RELEASE_TOKEN || (fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, "utf8") : "")).trim();
  if (!token) throw new Error(`No release token: put the server's token in ${tokenFile}`);
  for (const channel of channels) {
    for (const name of made[channel].files) {
      const form = new FormData();
      form.append("channel", channel);
      form.append("file", await fs.openAsBlob(path.join(made[channel].out, name)), name);
      const response = await fetch(`${server}/api/desktop/publish`, { method: "POST", headers: { "X-Release-Token": token }, body: form });
      const text = await response.text();
      if (!response.ok) throw new Error(`Publishing ${channel}/${name} failed: HTTP ${response.status} ${text.slice(0, 300)}`);
      console.log(`published ${channel}/${name}`);
    }
  }
  console.log(`\nPublished ${version}: installed apps update from ${server}/media/desktop/, the download page is ${server}/download`);
})().catch((error) => { console.error(error.message || error); process.exit(1); });
