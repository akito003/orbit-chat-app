import { useChatStore } from "../store/useChatStore.js";
import Sidebar from "../components/Sidebar.jsx";
import ChatContainer from "../components/ChatContainer.jsx";
import NoChatSelected from "../components/NoChatSelected.jsx";
import ConnectionBanner from "../components/ConnectionBanner.jsx";
import { useMediaQuery } from "../lib/useMediaQuery.js";

const HomePage = () => {
  const { selectedUser } = useChatStore();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const sidebarIsInactive = !isDesktop && Boolean(selectedUser);
  const chatIsInactive = !isDesktop && !selectedUser;

  return (
    <div className="h-dvh bg-zinc-950 pt-16 flex flex-col">
      <ConnectionBanner />
      <div className="flex-1 min-h-0 flex items-center justify-center px-0 sm:px-4 sm:py-4">
        <div className="relative bg-zinc-900/40 border-0 sm:border border-zinc-800/80 rounded-none sm:rounded-2xl w-full max-w-7xl h-full shadow-2xl flex overflow-hidden backdrop-blur-md">
          {/* Sidebar / chat use a mobile track; desktop keeps both panes visible. */}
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

          {/* Chat / Empty Area */}
          <div
            data-home-pane="chat"
            aria-hidden={chatIsInactive}
            inert={chatIsInactive}
            className={`absolute inset-0 h-full min-w-0 flex flex-1 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform md:relative md:inset-auto md:translate-x-0 md:transition-none md:will-change-auto ${
              selectedUser ? "translate-x-0" : "translate-x-full"
            }`}
          >
            {!selectedUser ? <NoChatSelected /> : <ChatContainer />}
          </div>
        </div>
      </div>
    </div>
  );
};

export default HomePage;
