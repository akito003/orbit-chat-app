import { Link } from "react-router-dom";
import { useAuthStore } from "../store/useAuthStore.js";
import { useClerk } from "@clerk/react";
import { APP_NAME } from "../lib/brand.js";
import { LogOut, Zap } from "lucide-react";

const Navbar = () => {
  const { authUser, clearAuth } = useAuthStore();
  const { signOut } = useClerk();

  const handleLogout = async () => {
    try {
      await signOut();
    } catch (err) {
      console.error("Clerk signOut error:", err);
    } finally {
      clearAuth();
    }
  };

  return (
    <header className="bg-void/80 border-b border-rim fixed w-full top-0 z-40 backdrop-blur-lg">
      <div className="container mx-auto px-4 h-16">
        <div className="flex items-center justify-between h-full">
          {/* Logo */}
          <div className="flex items-center gap-8">
            <Link
              to="/"
              className="flex items-center gap-2.5 hover:opacity-90 transition-opacity group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet rounded-lg"
            >
              <div className="w-9 h-9 rounded-xl bg-violet-button flex items-center justify-center shadow-hard group-hover:scale-105 transition-transform">
                <Zap className="w-5 h-5 text-white fill-white" />
              </div>
              <span className="text-lg font-display font-bold lowercase tracking-tight text-text">
                {APP_NAME}
                <span className="text-corona" aria-hidden="true">.</span>
              </span>
            </Link>
          </div>

          {/* Right actions */}
          <div className="flex items-center gap-3">
            {authUser && (
              <>
                <Link
                  to="/profile"
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium text-text hover:bg-surface transition-colors border border-transparent hover:border-rim focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
                >
                  {authUser.profilePic ? (
                    <img
                      src={authUser.profilePic}
                      alt={authUser.fullName}
                      className="w-7 h-7 rounded-full object-cover border border-violet/40"
                    />
                  ) : (
                    <div className="w-7 h-7 rounded-full bg-violet/20 text-violet-300 flex items-center justify-center text-xs font-bold border border-violet/35">
                      {authUser.fullName?.charAt(0)?.toUpperCase() || "U"}
                    </div>
                  )}
                  <span className="hidden sm:inline">{authUser.fullName}</span>
                </Link>

                <button
                  onClick={handleLogout}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium text-muted hover:text-danger hover:bg-danger/10 transition-colors border border-transparent hover:border-danger/25 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
                  title="Logout"
                >
                  <LogOut className="w-4 h-4" />
                  <span className="hidden sm:inline">Logout</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};

export default Navbar;
