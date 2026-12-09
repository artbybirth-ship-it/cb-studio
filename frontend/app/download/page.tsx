import type { Metadata } from "next";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";
import DownloadChoice from "./DownloadChoice";

export const metadata: Metadata = { title: "Download for Mac" };

/** The desktop app for Mac, from this server (tools/desktop/release.cjs publishes it; installed apps update themselves from here). */
export default function DownloadPage() {
  return (
    <main className="marketing-page">
      <SiteHeader />
      <section className="site-shell download-section">
        <h1>CharacterBazaar Studio for Mac</h1>
        <p className="download-lead">The full studio as a desktop app: it works on your own computer, uses all of its processor cores and its video encoder for exports, and keeps itself up to date.</p>
        <DownloadChoice />
      </section>
      <SiteFooter />
    </main>
  );
}
