import { useChatStore } from "../store/useChatStore.js";
import OrbitRail from "../components/OrbitRail.jsx";
import MobileBottomPill from "../components/MobileBottomPill.jsx";
import Sidebar from "../components/Sidebar.jsx";
import ChatContainer from "../components/ChatContainer.jsx";
import NoChatSelected from "../components/NoChatSelected.jsx";
import ConnectionBanner from "../components/ConnectionBanner.jsx";
import { useMediaQuery } from "../lib/useMediaQuery.js";
import { shouldShowMobileBottomPill } from "../lib/homeShell.js";

const HomePage = () => {
  const { selectedUser } = useChatStore();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const sidebarIsInactive = !isDesktop && Boolean(selectedUser);
  const chatIsInactive = !isDesktop && !selectedUser;
  const showMobilePill = shouldShowMobileBottomPill({
    isDesktop,
    hasSelectedUser: Boolean(selectedUser),
  });

  return (
    <div className="h-dvh bg-void pt-16 flex flex-col">
      <ConnectionBanner />
      <div className="flex-1 min-h-0 flex items-center justify-center px-0 sm:px-4 sm:py-4">
        <div className="relative glass rounded-none sm:rounded-2xl border-0 sm:border border-rim w-full max-w-[1440px] h-full shadow-2xl flex overflow-hidden">
          {/* Orbit Rail (tablet 72px, desktop 84px) */}
          <OrbitRail />

          {/* Chats Panel (mobile full screen, tablet 280px, desktop 340px) */}
          <div
            data-home-pane="sidebar"
            aria-hidden={sidebarIsInactive}
            inert={sidebarIsInactive}
            className={`h-full w-full shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform md:w-auto md:translate-x-0 md:transition-none md:will-change-auto ${
              selectedUser ? "-translate-x-full" : "translate-x-0"
            }`}
          >
            <Sidebar />
          </div>

          {/* Main Canvas (conversation or calm empty state) */}
          <section
            aria-label="Conversation"
            data-home-pane="chat"
            aria-hidden={chatIsInactive}
            inert={chatIsInactive}
            className={`absolute inset-0 h-full min-w-0 flex flex-1 bg-void/15 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform md:relative md:inset-auto md:translate-x-0 md:transition-none md:will-change-auto ${
              selectedUser ? "translate-x-0" : "translate-x-full"
            }`}
          >
            {!selectedUser ? <NoChatSelected /> : <ChatContainer />}
          </section>
        </div>
      </div>

      {/* Floating glass bottom pill nav on mobile (hidden inside an open chat) */}
      <MobileBottomPill visible={showMobilePill} />
    </div>
  );
};

export default HomePage;
