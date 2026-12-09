"use strict";
/**
 * The desktop app keeps itself up to date from the CB server (no Apple signing needed).
 *
 * Two builds are published: "main" (current Electron, macOS 12 Monterey and later) and "legacy" (Electron 32, macOS 10.15 Catalina
 * and 11 Big Sur). The app picks by the Mac's own macOS version, so a Mac moved to a newer macOS moves to the main build by itself.
 *
 * On the server, per build: latest.json (version, the .zip and .dmg with their SHA-512 and size) and latest.json.sig, an Ed25519
 * signature of latest.json made with the release key (kept on the computer that builds releases, never on the server). The app has
 * the public key: a latest.json not signed with the release key, or a download whose SHA-512 is not the one signed, is never installed
 * (so plain HTTP cannot be used to slip in a different app).
 *
 * A newer version is downloaded in the background, unpacked next to the app's data, and installed when the app quits: a small script
 * waits for the app to close, swaps the app bundle for the new one (the old one is put back if that fails) and, after "Restart Now",
 * opens it again. Downloaded by the app itself, the new bundle carries no quarantine flag, so macOS opens it without asking.
 *
 * CB_UPDATE_URL overrides the server (checks); CB_UPDATE_OFF=1 turns updates off; CB_UPDATE_TEST=1 installs and restarts without asking,
 * CB_UPDATE_SOON=1 checks 3 s after start (checks).
 */
const { app, dialog } = require("electron");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const https = require("https");
const os = require("os");
const path = require("path");
const { spawn, execFile } = require("child_process");
const PUBLIC_KEY = require("./update-key.cjs");

const DEFAULT_BASE = "http://122.180.242.125:3000/media/desktop";
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

/** macOS 12 Monterey is Darwin 21: the main build from there on, the legacy build before. */
function channelFor() {
  const darwin = Number.parseInt(os.release(), 10) || 0;
  return darwin >= 21 ? "main" : "legacy";
}

/** Whether version a is newer than b (numbers separated by dots). */
function newer(a, b) {
  const pa = String(a).split(".").map((n) => Number.parseInt(n, 10) || 0), pb = String(b).split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}

function get(url, { maxBytes = 1 << 20, toFile = null, onProgress = null } = {}) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith("https:") ? https : http;
    const request = lib.get(url, { headers: { "Cache-Control": "no-cache", "User-Agent": `CharacterBazaarStudio/${app.getVersion()}` } }, (response) => {
      if (response.statusCode && response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        response.resume();
        return get(new URL(response.headers.location, url).toString(), { maxBytes, toFile, onProgress }).then(resolve, reject);
      }
      if (response.statusCode !== 200) { response.resume(); return reject(new Error(`HTTP ${response.statusCode} for ${url}`)); }
      const total = Number(response.headers["content-length"]) || 0;
      const hash = crypto.createHash("sha512");
      let size = 0;
      if (toFile) {
        const out = fs.createWriteStream(toFile);
        response.on("data", (chunk) => { hash.update(chunk); size += chunk.length; onProgress?.(size, total); });
        response.pipe(out);
        out.on("finish", () => resolve({ size, sha512: hash.digest("hex") }));
        out.on("error", reject);
        response.on("error", reject);
        return;
      }
      const chunks = [];
      response.on("data", (chunk) => {
        size += chunk.length;
        if (size > maxBytes) { request.destroy(new Error("Response too large")); return; }
        chunks.push(chunk);
      });
      response.on("end", () => resolve(Buffer.concat(chunks)));
      response.on("error", reject);
    });
    request.setTimeout(60000, () => request.destroy(new Error(`Timed out: ${url}`)));
    request.on("error", reject);
  });
}

function run(file, args) {
  return new Promise((resolve, reject) => execFile(file, args, { maxBuffer: 1 << 20 }, (error, stdout, stderr) => (error ? reject(new Error(`${file}: ${stderr || error.message}`)) : resolve(stdout))));
}

/** The .app bundle this app runs from (…/CharacterBazaar Studio.app). */
function bundlePath() {
  return path.resolve(process.execPath, "..", "..", "..");
}

function createUpdater({ log, window }) {
  const base = (process.env.CB_UPDATE_URL || DEFAULT_BASE).replace(/\/$/, "");
  const channel = channelFor();
  const folder = path.join(app.getPath("userData"), "updates");
  const box = (options) => { const w = window(); return w ? dialog.showMessageBox(w, options) : dialog.showMessageBox(options); };
  /** A newer version unpacked and checked, waiting to be installed: { version, appPath, notes }. */
  let staged = null;
  let checking = null;
  let installOnQuit = false;
  let restartAfter = false;

  async function manifest() {
    const url = `${base}/${channel}/latest.json`;
    const body = await get(url);
    const signature = (await get(`${url}.sig`)).toString("utf8").trim();
    const ok = crypto.verify(null, body, PUBLIC_KEY, Buffer.from(signature, "base64"));
    if (!ok) throw new Error("The update's signature does not match the release key: not installed");
    const data = JSON.parse(body.toString("utf8"));
    if (data.channel !== channel) throw new Error(`The update is for the ${data.channel} build, this Mac needs the ${channel} build`);
    return { data, url };
  }

  async function download(found) {
    const { data, url } = found;
    const zip = data.zip;
    if (!zip || !zip.url || !/^[0-9a-f]{128}$/.test(String(zip.sha512 || ""))) throw new Error("The update lists no download");
    fs.mkdirSync(folder, { recursive: true });
    // Earlier downloads and unpacked versions are let go.
    for (const name of fs.readdirSync(folder)) fs.rmSync(path.join(folder, name), { recursive: true, force: true });
    const zipFile = path.join(folder, `${data.version}.zip`);
    let shown = -1;
    const got = await get(new URL(zip.url, url).toString(), {
      toFile: zipFile,
      onProgress: (done, total) => {
        const percent = total ? Math.floor((done / total) * 100) : -1;
        if (percent >= 0 && percent % 10 === 0 && percent !== shown) { shown = percent; log("Update download", data.version, `${percent}%`); }
      },
    });
    if (got.sha512 !== zip.sha512 || (zip.size && got.size !== zip.size)) {
      fs.rmSync(zipFile, { force: true });
      throw new Error("The downloaded update is not the one signed: not installed");
    }
    const unpacked = path.join(folder, data.version);
    await run("/usr/bin/ditto", ["-x", "-k", zipFile, unpacked]);
    fs.rmSync(zipFile, { force: true });
    const appName = fs.readdirSync(unpacked).find((name) => name.endsWith(".app"));
    if (!appName) throw new Error("The update has no app in it");
    const appPath = path.join(unpacked, appName);
    // The new app's own version, as a last check that it is the one listed.
    const plist = await run("/usr/bin/plutil", ["-extract", "CFBundleShortVersionString", "raw", path.join(appPath, "Contents", "Info.plist")]);
    if (plist.trim() !== String(data.version)) throw new Error(`The update says ${data.version} but holds ${plist.trim()}`);
    return { version: String(data.version), appPath, notes: String(data.notes || "") };
  }

  /** Looks for a newer version; `asked` (the menu): tells the user what it found. */
  async function check(asked = false) {
    if (checking) return checking;
    checking = (async () => {
      try {
        if (staged) { if (asked) await offer(); return; }
        const found = await manifest();
        if (!newer(found.data.version, app.getVersion())) {
          log("Up to date", { channel, version: app.getVersion() });
          if (asked) await box({ type: "info", message: "CharacterBazaar Studio is up to date", detail: `Version ${app.getVersion()} (${channel} build).` });
          return;
        }
        log("Update found", { channel, from: app.getVersion(), to: found.data.version });
        staged = await download(found);
        installOnQuit = true;
        log("Update ready", staged);
        await offer();
      } catch (error) {
        log("Update check failed", error);
        if (asked) await box({ type: "warning", message: "Could not check for updates", detail: String(error && error.message ? error.message : error) });
      } finally {
        checking = null;
      }
    })();
    return checking;
  }

  async function offer() {
    if (!staged) return;
    // Checks (tools/desktop): install and restart without asking.
    if (process.env.CB_UPDATE_TEST === "1") { restartAfter = true; app.quit(); return; }
    const { response } = await box({
      type: "info",
      buttons: ["Restart Now", "Later"],
      defaultId: 0,
      cancelId: 1,
      message: `CharacterBazaar Studio ${staged.version} is ready`,
      detail: `${staged.notes ? `${staged.notes}\n\n` : ""}It is installed when you restart the app${"\n"}(or when you quit it).`,
    });
    if (response === 0) { restartAfter = true; app.quit(); }
  }

  /** On quit: the waiting version replaces this app once it has closed (and is opened again after "Restart Now"). */
  function installOnExit() {
    if (!installOnQuit || !staged) return;
    installOnQuit = false;
    const target = bundlePath();
    if (!target.endsWith(".app")) { log("Update not installed: not running from an app bundle", target); return; }
    try { fs.accessSync(path.dirname(target), fs.constants.W_OK); } catch (_) { log("Update not installed: no permission to write", path.dirname(target)); return; }
    const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
    const script = [
      `while kill -0 ${process.pid} 2>/dev/null; do sleep 0.2; done`,
      `old=${q(`${target}.replaced`)}`,
      `rm -rf "$old"`,
      `if mv ${q(target)} "$old" && mv ${q(staged.appPath)} ${q(target)}; then rm -rf "$old"; else [ -d "$old" ] && [ ! -d ${q(target)} ] && mv "$old" ${q(target)}; fi`,
      `xattr -dr com.apple.quarantine ${q(target)} 2>/dev/null`,
      // Opened again as usual; a test copy (CB_USER_DATA) is started directly so it keeps its own data folder and update server.
      !restartAfter ? "true" : process.env.CB_USER_DATA ? `nohup ${q(path.join(target, "Contents", "MacOS", path.basename(process.execPath)))} >/dev/null 2>&1 &` : `open ${q(target)}`,
    ].join("\n");
    log("Installing update on exit", { version: staged.version, target, restart: restartAfter });
    spawn("/bin/bash", ["-c", script], { detached: true, stdio: "ignore" }).unref();
  }

  function start() {
    if (process.env.CB_UPDATE_OFF === "1" || process.platform !== "darwin") return;
    app.on("will-quit", installOnExit);
    setTimeout(() => check(false), process.env.CB_UPDATE_SOON === "1" ? 3000 : 15000);
    setInterval(() => check(false), CHECK_EVERY_MS).unref();
  }

  return { start, check, channel };
}

module.exports = { createUpdater, channelFor, newer };
