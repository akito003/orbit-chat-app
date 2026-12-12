import { BrowserRouter } from "react-router-dom";
import { ClerkProvider } from "@clerk/react";
import App from "../App.jsx";

const AppRoot = () => {
  const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

  if (!publishableKey || publishableKey === "pk_test_placeholder") {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-zinc-900 border border-zinc-800 rounded-2xl p-6 text-center space-y-4 shadow-2xl">
          <div className="w-12 h-12 rounded-xl bg-indigo-600/20 text-indigo-400 flex items-center justify-center mx-auto text-xl font-bold">
            ⚡
          </div>
          <h2 className="text-xl font-bold text-zinc-100">Clerk Configuration Required</h2>
          <p className="text-sm text-zinc-400 leading-relaxed">
            Please add your Clerk Publishable Key to your{" "}
            <code className="text-indigo-400 bg-zinc-800 px-1.5 py-0.5 rounded">
              frontend/.env
            </code>{" "}
            file:
          </p>
          <div className="p-3 bg-zinc-950 rounded-lg text-xs font-mono text-zinc-300 text-left border border-zinc-800">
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
