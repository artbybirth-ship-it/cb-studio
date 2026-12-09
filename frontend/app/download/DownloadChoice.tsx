"use client";
/**
 * Which Mac build to offer: "main" (macOS 12 Monterey and later) or "legacy" (macOS 10.15 Catalina, 11 Big Sur). Browsers say every Mac
 * runs "10.15.7"; Chrome and Edge give the real macOS version when asked (navigator.userAgentData), Safari never does, so there the
 * main build is offered with the other beside it. Once installed, the app moves to the right build by itself (electron/updater.cjs).
 */
import { useEffect, useState } from "react";

type Entry = { url: string; size: number };
type Manifest = { version: string; date: string; minimumSystemVersion: string; dmg: Entry };
type Builds = { main?: Manifest; legacy?: Manifest };
const BASE = "/media/desktop";

async function manifestOf(channel: "main" | "legacy"): Promise<Manifest | undefined> {
  try {
    const response = await fetch(`${BASE}/${channel}/latest.json`, { cache: "no-store" });
    return response.ok ? await response.json() : undefined;
  } catch { return undefined; }
}

/** The Mac's macOS major version when the browser tells it (Chrome, Edge), else null. */
async function macVersion(): Promise<number | null> {
  const hints = (navigator as Navigator & { userAgentData?: { platform?: string; getHighEntropyValues?: (keys: string[]) => Promise<{ platformVersion?: string }> } }).userAgentData;
  if (!hints?.getHighEntropyValues || hints.platform !== "macOS") return null;
  try {
    const { platformVersion } = await hints.getHighEntropyValues(["platformVersion"]);
    const major = Number.parseInt(String(platformVersion || ""), 10);
    return Number.isFinite(major) && major > 0 ? major : null;
  } catch { return null; }
}

const megabytes = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;

export default function DownloadChoice() {
  const [builds, setBuilds] = useState<Builds | null>(null);
  const [mac, setMac] = useState<number | null>(null);
  useEffect(() => {
    void Promise.all([manifestOf("main"), manifestOf("legacy"), macVersion()]).then(([main, legacy, version]) => { setBuilds({ main, legacy }); setMac(version); });
  }, []);
  if (!builds) return <p className="download-note">Looking for the latest version…</p>;
  if (!builds.main && !builds.legacy) return <p className="download-note">No desktop version is published on this server yet.</p>;
  // The build for this Mac: legacy below macOS 12 when the browser says so; otherwise main (the other offered beside it).
  const pick: "main" | "legacy" = mac !== null && mac < 12 ? "legacy" : "main";
  const first = builds[pick] ? pick : pick === "main" ? "legacy" : "main";
  const other = first === "main" ? "legacy" : "main";
  const label = (channel: "main" | "legacy") => (channel === "main" ? "macOS 12 Monterey or later" : "macOS 10.15 Catalina or 11 Big Sur");
  const chosen = builds[first]!;
  return (
    <div className="download-choice">
      <a className="primary-button big-button" href={`${BASE}/${first}/${chosen.dmg.url}`} download>
        Download for Mac <span>↓</span>
      </a>
      <p className="download-note">
        Version {chosen.version} · {label(first)} · Intel and Apple Silicon · {megabytes(chosen.dmg.size)}
        {mac !== null ? ` · this Mac runs macOS ${mac}` : ""}
      </p>
      {builds[other] && (
        <p className="download-note">
          {other === "legacy" ? "Using an older Mac (macOS 10.15 Catalina or 11 Big Sur)? " : "On macOS 12 or later? "}
          <a href={`${BASE}/${other}/${builds[other]!.dmg.url}`} download>Download the {other === "legacy" ? "version for older Macs" : "current version"}</a>
          {` (${megabytes(builds[other]!.dmg.size)})`}
        </p>
      )}
      <p className="download-note download-first-open">
        First time: open the downloaded file and drag the app into Applications. The app is not signed by Apple yet, so the first time,
        right-click it in Applications and choose Open (on macOS 15, allow it in System Settings › Privacy &amp; Security). After that it
        updates itself.
      </p>
    </div>
  );
}
