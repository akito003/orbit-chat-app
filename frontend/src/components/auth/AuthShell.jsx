import AuthImagePanel from "../AuthImagePanel.jsx";
import { APP_NAME } from "../../lib/brand.js";
import { GlassPanel } from "../ui/index.js";

const GRAIN_SVG_URI =
  "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='1'/%3E%3C/svg%3E\")";

const AuthShell = ({
  heroTitle = APP_NAME,
  heroSubtitle = "FAST, PRIVATE MESSAGING — BUILT FOR REAL CONVERSATIONS.",
  showSamples = true,
  formCardRef,
  children,
}) => {
  return (
    <div className="relative min-h-dvh w-full bg-void text-text overflow-x-hidden pt-16">
      {/* Single soft violet glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_24%_32%,rgba(139,92,246,0.22),transparent_58%)]"
      />

      {/* Very small subtle crimson glow in one corner */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_94%_92%,rgba(255,46,84,0.12),transparent_26%)]"
      />

      {/* Subtle inline SVG grain texture */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.045]"
        style={{ backgroundImage: GRAIN_SVG_URI, backgroundRepeat: "repeat" }}
      />

      {/* Asymmetric two-part desktop layout / stacked mobile layout */}
      <div className="relative z-10 mx-auto grid min-h-[calc(100dvh-4rem)] w-full max-w-6xl grid-cols-1 items-center gap-8 px-4 py-8 sm:px-8 lg:grid-cols-[1.15fr_0.85fr] lg:gap-12 lg:px-12">
        <AuthImagePanel
          title={heroTitle}
          subtitle={heroSubtitle}
          showSamples={showSamples}
        />

        <div ref={formCardRef} className="w-full max-w-md mx-auto">
          <GlassPanel className="p-6 sm:p-8 space-y-6">{children}</GlassPanel>
        </div>
      </div>
    </div>
  );
};

export default AuthShell;
