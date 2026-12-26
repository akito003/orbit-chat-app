import { BrowserRouter } from "react-router-dom";
import { ClerkProvider } from "@clerk/react";
import { Zap } from "lucide-react";
import App from "../App.jsx";

const AppRoot = () => {
  const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

  if (!publishableKey || publishableKey === "pk_test_placeholder") {
    return (
      <div className="min-h-dvh bg-void text-text flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-surface border border-rim rounded-2xl p-6 text-center space-y-4 shadow-2xl">
          <div className="w-12 h-12 rounded-xl bg-violet/15 border border-violet/30 text-violet-300 flex items-center justify-center mx-auto">
            <Zap className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="text-xl font-display font-bold text-text">Clerk Configuration Required</h2>
          <p className="text-sm text-muted leading-relaxed">
            Please add your Clerk Publishable Key to your{" "}
            <code className="text-violet-300 bg-void px-1.5 py-0.5 rounded border border-rim">
              frontend/.env
            </code>{" "}
            file:
          </p>
          <div className="p-3 bg-void rounded-lg text-xs font-mono text-text text-left border border-rim">
            VITE_CLERK_PUBLISHABLE_KEY=pk_test_...
          </div>
        </div>
      </div>
    );
  }

  return (
    <ClerkProvider publishableKey={publishableKey}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ClerkProvider>
  );
};

export default AppRoot;
