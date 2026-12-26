import { useNavigate } from "react-router-dom";
import { Compass, UserCheck, Users } from "lucide-react";
import { useChatStore } from "../store/useChatStore.js";
import { useMediaQuery } from "../lib/useMediaQuery.js";
import { shouldShowMobileBottomPill } from "../lib/homeShell.js";
import OrbitRail from "../components/OrbitRail.jsx";
import MobileBottomPill from "../components/MobileBottomPill.jsx";
import ConnectionBanner from "../components/ConnectionBanner.jsx";
import DiscoverPeoplePanel from "../components/DiscoverPeoplePanel.jsx";
import FriendRequestsPanel from "../components/FriendRequestsPanel.jsx";
import { APP_NAME } from "../lib/brand.js";

const DiscoverPage = () => {
  const navigate = useNavigate();
  const startConversationWithUser = useChatStore(
    (s) => s.startConversationWithUser
  );
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const showMobilePill = shouldShowMobileBottomPill({
    isDesktop,
    hasSelectedUser: false,
  });

  const handleMessageFriend = (user) => {
    startConversationWithUser(user);
    navigate("/");
  };

  return (
    <div className="h-dvh bg-void pt-16 flex flex-col">
      <ConnectionBanner />
      <div className="flex-1 min-h-0 flex items-center justify-center px-0 sm:px-4 sm:py-4">
        <div className="relative glass rounded-none sm:rounded-2xl border-0 sm:border border-rim w-full max-w-7xl h-full shadow-2xl flex overflow-hidden">
          <OrbitRail />

          <div
            data-discover-content
            className="flex-1 min-w-0 h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 pb-28 md:pb-8 space-y-6 scrollbar-thin scrollbar-thumb-rim"
          >
            {/* Page heading */}
            <header className="space-y-1">
              <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.18em] text-muted">
                <Compass className="w-3.5 h-3.5 text-violet-300" aria-hidden="true" />
                <span>{APP_NAME} Network</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-text">
                Discover
              </h1>
              <p className="text-sm text-muted">
                Find people to connect with and manage your friend requests.
              </p>
            </header>

            {/* Structured sections (future stories/status sections can sit directly above these) */}
            <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_0.8fr] gap-6 items-start">
              <section
                aria-labelledby="discover-find-people-heading"
                className="rounded-2xl bg-surface/85 border border-rim overflow-hidden flex flex-col"
              >
                <div className="px-4 py-3.5 border-b border-rim flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-violet/15 border border-violet/30 flex items-center justify-center">
                    <Users className="w-4 h-4 text-violet-300" aria-hidden="true" />
                  </div>
                  <div>
                    <h2
                      id="discover-find-people-heading"
                      className="text-sm font-semibold text-text"
                    >
                      Find People
                    </h2>
                    <p className="text-xs text-muted">
                      Search {APP_NAME} users and send friend requests
                    </p>
                  </div>
                </div>

                <DiscoverPeoplePanel
                  isActive={true}
                  onMessageFriend={handleMessageFriend}
                  listClassName="max-h-[55vh]"
                />
              </section>

              <section
                aria-labelledby="discover-requests-heading"
                className="rounded-2xl bg-surface/85 border border-rim overflow-hidden flex flex-col"
              >
                <div className="px-4 py-3.5 border-b border-rim flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-violet/15 border border-violet/30 flex items-center justify-center">
                    <UserCheck className="w-4 h-4 text-violet-300" aria-hidden="true" />
                  </div>
                  <div>
                    <h2
                      id="discover-requests-heading"
                      className="text-sm font-semibold text-text"
                    >
                      Friend Requests
                    </h2>
                    <p className="text-xs text-muted">
                      Respond to incoming or cancel outgoing requests
                    </p>
                  </div>
                </div>

                <div className="p-4 max-h-[55vh] overflow-y-auto scrollbar-thin scrollbar-thumb-rim">
                  <FriendRequestsPanel />
                </div>
              </section>
            </div>
          </div>
        </div>
      </div>

      <MobileBottomPill visible={showMobilePill} />
    </div>
  );
};

export default DiscoverPage;
