import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "Transcreation Bench",
  description: "Mine an organization's own translations, build a master prompt, translate in its voice.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="masthead">
          <div className="inner">
            <div className="wordmark">Transcreation<span className="x">·</span>Bench</div>
            <div className="mono faint" style={{ fontSize: 11, letterSpacing: "0.12em" }}>
              CORPUS → PROMPT → TRANSLATION
            </div>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
