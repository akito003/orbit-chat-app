import { Zap } from "lucide-react";
import { APP_NAME } from "../lib/brand.js";

const NoChatSelected = () => {
  return (
    <div className="motion-page-enter w-full flex-1 flex flex-col items-center justify-center p-16 bg-void/20">
      <div className="max-w-md text-center space-y-5">
        {/* Icon display */}
        <div className="flex justify-center gap-4 mb-4">
          <div className="relative">
            <div className="motion-float w-16 h-16 rounded-2xl bg-violet/15 border border-violet/30 flex items-center justify-center shadow-hard">
              <Zap className="w-8 h-8 text-violet-300 fill-violet/25" />
            </div>
          </div>
        </div>

        {/* Welcome text */}
        <h2 className="text-2xl font-display font-bold text-text tracking-tight">
          Welcome to {APP_NAME}
        </h2>
        <p className="text-muted text-sm leading-relaxed">
          Select a contact from the sidebar to start a real-time conversation or share photos seamlessly.
        </p>

        <div className="pt-2 flex items-center justify-center gap-6 text-xs text-muted font-mono">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-success" />
            Live presence
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-violet" />
            End-to-end sync
          </span>
        </div>
      </div>
    </div>
  );
};

export default NoChatSelected;
