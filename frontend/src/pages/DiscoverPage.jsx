import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Compass, SmilePlus, Sparkles, UserCheck, Users } from "lucide-react";
import { useAuthStore } from "../store/useAuthStore.js";
import { useChatStore } from "../store/useChatStore.js";
import { useFriendStore } from "../store/useFriendStore.js";
import { useStoryStore } from "../store/useStoryStore.js";
import { useMediaQuery } from "../lib/useMediaQuery.js";
import { shouldShowMobileBottomPill } from "../lib/homeShell.js";
import { getFriendsWithActiveStatus, isStatusActive } from "../lib/status.js";
import OrbitRail from "../components/OrbitRail.jsx";
import MobileBottomPill from "../components/MobileBottomPill.jsx";
import ConnectionBanner from "../components/ConnectionBanner.jsx";
import DiscoverPeoplePanel from "../components/DiscoverPeoplePanel.jsx";
import FriendRequestsPanel from "../components/FriendRequestsPanel.jsx";
import StatusChip from "../components/StatusChip.jsx";
import SetStatusModal from "../components/SetStatusModal.jsx";
import StoriesStrip from "../components/StoriesStrip.jsx";
import StoryComposerModal from "../components/StoryComposerModal.jsx";
import StoryViewerModal from "../components/StoryViewerModal.jsx";
import { APP_NAME } from "../lib/brand.js";

const DiscoverPage = () => {
  const navigate = useNavigate();
  const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);
  const [isStoryComposerOpen, setIsStoryComposerOpen] = useState(false);

  const authUser = useAuthStore((s) => s.authUser);
  const onlineUsers = useAuthStore((s) => s.onlineUsers);
  const startConversationWithUser = useChatStore(
    (s) => s.startConversationWithUser
  );
  const friends = useFriendStore((s) => s.friends);
  const storyFeedGroups = useStoryStore((s) => s.feedGroups);
  const isStoriesLoading = useStoryStore((s) => s.isLoading);
  const loadStoryFeed = useStoryStore((s) => s.loadFeed);
  const openStoryViewer = useStoryStore((s) => s.openViewer);

  useEffect(() => {
    if (authUser?._id) {
      loadStoryFeed();
    }
  }, [authUser?._id, loadStoryFeed]);

  const isDesktop = useMediaQuery("(min-width: 768px)");
  const showMobilePill = shouldShowMobileBottomPill({
    isDesktop,
    hasSelectedUser: false,
  });

  const activeFriendsStatuses = useMemo(
    () => getFriendsWithActiveStatus(friends),
    [friends]
  );

  const myStatus = authUser?.status || null;
  const hasMyStatus = isStatusActive(myStatus);

  const handleMessageFriend = (user) => {
    startConversationWithUser(user);
    navigate("/");
  };

  return (
    <div className="h-dvh bg-void flex flex-col">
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
                Share what you are up to, find people to connect with, and manage friend requests.
              </p>
            </header>

            {/* Stories section (above Friends' status) */}
            <StoriesStrip
              feedGroups={storyFeedGroups}
              myUserId={authUser?._id || null}
              isLoading={isStoriesLoading}
              onAddStory={() => setIsStoryComposerOpen(true)}
              onOpenGroup={(userId) => openStoryViewer(userId)}
            />

            {/* Your status row */}
            <section
              aria-labelledby="discover-your-status-heading"
              data-your-status-section
              className="rounded-2xl bg-surface/85 border border-rim px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0 space-y-1">
                <h2
                  id="discover-your-status-heading"
                  className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted"
                >
                  Your status
                </h2>
                {hasMyStatus ? (
                  <div className="flex items-center gap-2 min-w-0">
                    <StatusChip status={myStatus} />
                  </div>
                ) : (
                  <p className="text-xs text-muted">
                    Share a quick emoji or note with your accepted friends.
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setIsStatusModalOpen(true)}
                aria-label={hasMyStatus ? "Edit your status" : "Set status"}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-violet-button hover:bg-violet text-white px-4 py-2 text-xs font-medium shadow-hard transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
              >
                <SmilePlus className="w-4 h-4" aria-hidden="true" />
                <span>{hasMyStatus ? "Edit status" : "Set status"}</span>
              </button>
            </section>

            {/* Friends' status section */}
            <section
              aria-labelledby="discover-friends-status-heading"
              data-friends-status-section
              className="rounded-2xl bg-surface/85 border border-rim overflow-hidden"
            >
              <div className="px-4 py-3.5 border-b border-rim flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-violet/15 border border-violet/30 flex items-center justify-center">
                    <Sparkles className="w-4 h-4 text-violet-300" aria-hidden="true" />
                  </div>
                  <div>
                    <h2
                      id="discover-friends-status-heading"
                      className="text-sm font-semibold text-text"
                    >
                      Friends&apos; status
                    </h2>
                    <p className="text-xs text-muted">
                      Active updates from your friends, most recent first
                    </p>
                  </div>
                </div>
                {activeFriendsStatuses.length > 0 && (
                  <span className="font-mono text-[11px] text-muted">
                    {activeFriendsStatuses.length}
                  </span>
                )}
              </div>

              {activeFriendsStatuses.length === 0 ? (
                <div
                  data-friends-status-empty
                  className="px-4 py-6 text-center text-xs text-muted"
                >
                  No friends have an active status right now.
                </div>
              ) : (
                <ul className="divide-y divide-rim">
                  {activeFriendsStatuses.map((friend) => {
                    const isOnline = onlineUsers.includes(friend._id);
                    return (
                      <li key={friend._id}>
                        <button
                          type="button"
                          onClick={() => handleMessageFriend(friend)}
                          aria-label={`Open chat with ${friend.fullName}`}
                          className="w-full min-h-[56px] px-4 py-3 flex items-center gap-3 hover:bg-void/45 transition-colors text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-violet"
                        >
                          <div
                            className={`shrink-0 ${
                              isOnline ? "orbit-ring-online" : "orbit-ring-offline"
                            }`}
                          >
                            {friend.profilePic ? (
                              <img
                                src={friend.profilePic}
                                alt={friend.fullName}
                                className="w-9 h-9 rounded-full object-cover bg-surface block"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-full bg-surface text-violet-300 flex items-center justify-center font-bold text-xs">
                                {friend.fullName?.charAt(0)?.toUpperCase() || "U"}
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-sm font-medium text-text truncate">
                              {friend.fullName}
                            </p>
                            <StatusChip status={friend.status} compact />
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Structured sections */}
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

      <SetStatusModal
        isOpen={isStatusModalOpen}
        onClose={() => setIsStatusModalOpen(false)}
        currentStatus={myStatus}
      />

      <StoryComposerModal
        isOpen={isStoryComposerOpen}
        onClose={() => setIsStoryComposerOpen(false)}
      />

      <StoryViewerModal />

      <MobileBottomPill visible={showMobilePill} />
    </div>
  );
};

export default DiscoverPage;
