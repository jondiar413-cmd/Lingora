import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AuthGate } from "@/components/AuthGate";
import { Header } from "@/components/Header";

// Premium Hybrid tokens (mirrors packages/design-tokens; keep in sync).
const navy = "#0B1026";
const purple = "#7C3AED";

export const metadata: Metadata = {
  title: "LINGORA CMS",
  description: "LINGORA content management — Learn Beyond Limits",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "Inter, system-ui, sans-serif", background: "#F1F5F9", color: navy }}>
        {/* AuthGate wraps header + pages: every route except /login
            requires a session (see components/AuthGate.tsx). */}
        <AuthGate>
          <Header />
          <main style={{ maxWidth: 1100, margin: "0 auto", padding: 24 }}>{children}</main>
          <footer style={{ padding: 24, fontSize: 13, color: "#475569", borderTop: `3px solid ${purple}` }}>
            LINGORA — Learn Beyond Limits. Content lifecycle: draft → review → publish.
          </footer>
        </AuthGate>
      </body>
    </html>
  );
}
