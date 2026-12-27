import { Plus, Sparkles } from "lucide-react";
import { getStoryBackgroundStyle } from "../lib/storyMedia.js";
import { formatStoryTimeAgo } from "../lib/stories.js";

const AvatarCircle = ({ user, sizeClass = "w-8 h-8" }) => {
  if (user?.profilePic) {
    return (
      <img
        src={user.profilePic}
        alt={user.fullName || "User"}
        className={`${sizeClass} rounded-full object-cover bg-surface block`}
      />
    );
  }
  return (
    <div
      className={`${sizeClass} rounded-full bg-surface text-violet-300 flex items-center justify-center font-bold text-xs`}
    >
      {user?.fullName?.charAt(0)?.toUpperCase() || "U"}
    </div>
  );
};

const StoriesStrip = ({
  feedGroups = [],
  myUserId = null,
  isLoading = false,
  onAddStory,
  onOpenGroup,
}) => {
  const hasStories = feedGroups.length > 0;

  return (
    <section
      aria-labelledby="discover-stories-heading"
      data-stories-section
      className="rounded-2xl bg-surface/85 border border-rim overflow-hidden"
    >
      <div className="px-4 py-3.5 border-b border-rim flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-violet/15 border border-violet/30 flex items-center justify-center">
            <Sparkles className="w-4 h-4 text-violet-300" aria-hidden="true" />
          </div>
          <div>
            <h2
              id="discover-stories-heading"
              className="text-sm font-semibold text-text"
            >
              Stories
            </h2>
            <p className="text-xs text-muted">
              Friends-only moments that vanish after 24 hours
            </p>
          </div>
        </div>
        {hasStories && (
          <span className="font-mono text-[11px] text-muted">
            {feedGroups.length}
          </span>
        )}
      </div>

      <div className="p-4 space-y-3">
        {/* Desktop: row of tall story cards */}
        <div
          data-stories-desktop
          className="hidden md:flex items-stretch gap-3 overflow-x-auto pb-1 scrollbar-thin scrollbar-thumb-rim"
        >
          {/* Add story card */}
          <button
            type="button"
            onClick={onAddStory}
            aria-label="Add story"
            className="w-28 h-40 shrink-0 rounded-2xl border border-dashed border-violet/45 bg-void/50 hover:bg-violet/10 hover:border-violet transition-colors flex flex-col items-center justify-center gap-2.5 p-3 text-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
          >
            <span className="w-10 h-10 rounded-full bg-violet-button text-white flex items-center justify-center shadow-hard">
              <Plus className="w-5 h-5" aria-hidden="true" />
            </span>
            <span className="text-xs font-medium text-text">Add story</span>
            <span className="font-mono text-[10px] text-muted uppercase tracking-wider">
              24h
            </span>
          </button>

          {feedGroups.map((group) => {
            const isOwn = Boolean(myUserId && group.user?._id === myUserId);
            const hasUnseen = Boolean(group.hasUnseen);
            const latest = group.stories?.[group.stories.length - 1] || null;
            const labelName = isOwn ? "Your story" : group.user?.fullName || "Friend";
            const countLabel = `${group.stories?.length || 0} ${
              (group.stories?.length || 0) === 1 ? "story" : "stories"
            }`;
            const statusText = isOwn ? countLabel : hasUnseen ? "New" : "Seen";

            return (
              <button
                key={group.user?._id}
                type="button"
                onClick={() => onOpenGroup(group.user?._id)}
                aria-label={`View ${labelName}, ${countLabel}${
                  !isOwn && hasUnseen ? ", unseen" : !isOwn ? ", seen" : ""
                }`}
                className={`relative w-28 h-40 shrink-0 rounded-2xl p-[2px] text-left overflow-hidden cursor-pointer transition-transform hover:-translate-y-0.5 motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet ${
                  hasUnseen ? "eclipse-ring" : "bg-rim"
                }`}
              >
                <div className="relative w-full h-full rounded-[14px] overflow-hidden bg-void flex flex-col justify-between p-2.5">
                  {/* Card background preview */}
                  {latest?.type === "image" && latest.media?.url ? (
                    <img
                      src={latest.media.url}
                      alt=""
                      className="absolute inset-0 w-full h-full object-cover opacity-75"
                    />
                  ) : latest?.type === "video" && latest.media?.url ? (
                    <video
                      src={latest.media.url}
                      muted
                      playsInline
                      preload="metadata"
                      aria-hidden="true"
                      className="absolute inset-0 w-full h-full object-cover opacity-75"
                    />
                  ) : (
                    <div
                      aria-hidden="true"
                      className="absolute inset-0"
                      style={getStoryBackgroundStyle(latest?.background)}
                    />
                  )}
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-b from-void/50 via-void/20 to-void/90"
                  />

                  {/* Top row: avatar + time */}
                  <div className="relative z-10 flex items-center justify-between gap-1">
                    <div
                      className={`rounded-full p-[2px] ${
                        hasUnseen ? "eclipse-ring" : "bg-muted/40"
                      }`}
                    >
                      <AvatarCircle user={group.user} sizeClass="w-7 h-7" />
                    </div>
                    {group.latestAt && (
                      <span className="font-mono text-[10px] text-text/90 bg-void/70 rounded-full px-1.5 py-0.5">
                        {formatStoryTimeAgo(group.latestAt)}
                      </span>
                    )}
                  </div>

                  {/* Text snippet preview for text stories */}
                  {latest?.type === "text" && latest.text && (
                    <p className="relative z-10 text-[11px] font-medium text-text line-clamp-2 leading-snug drop-shadow">
                      {latest.text}
                    </p>
                  )}

                  {/* Footer: name & seen/unseen label (never color alone) */}
                  <div className="relative z-10 space-y-0.5">
                    <p className="text-xs font-semibold text-text truncate">
                      {labelName}
                    </p>
                    <p
                      className={`font-mono text-[10px] uppercase tracking-wider ${
                        hasUnseen ? "text-corona" : "text-muted"
                      }`}
                    >
                      {statusText}
                    </p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Mobile: horizontally scrolling row of avatar rings with names */}
        <div
          data-stories-mobile
          className="flex md:hidden items-start gap-3 overflow-x-auto pb-1 -mx-1 px-1"
        >
          <button
            type="button"
            onClick={onAddStory}
            aria-label="Add story"
            className="min-w-[64px] shrink-0 flex flex-col items-center gap-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet rounded-xl py-1"
          >
            <span className="w-14 h-14 rounded-full border border-dashed border-violet/60 bg-void/60 flex items-center justify-center text-violet-300">
              <Plus className="w-6 h-6" aria-hidden="true" />
            </span>
            <span className="text-[11px] font-medium text-text truncate max-w-[68px]">
              Add story
            </span>
          </button>

          {feedGroups.map((group) => {
            const isOwn = Boolean(myUserId && group.user?._id === myUserId);
            const hasUnseen = Boolean(group.hasUnseen);
            const labelName = isOwn ? "You" : group.user?.fullName || "Friend";
            const firstWord = labelName.split(" ")[0];
            const statusText = isOwn ? "Yours" : hasUnseen ? "New" : "Seen";

            return (
              <button
                key={group.user?._id}
                type="button"
                onClick={() => onOpenGroup(group.user?._id)}
                aria-label={`View ${labelName}'s stories${
                  !isOwn && hasUnseen ? ", unseen" : !isOwn ? ", seen" : ""
                }`}
                className="min-w-[64px] shrink-0 flex flex-col items-center gap-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet rounded-xl py-1"
              >
                <span
                  className={`rounded-full p-[2.5px] ${
                    hasUnseen ? "eclipse-ring" : "bg-muted/35"
                  }`}
                >
                  <span className="block rounded-full bg-surface p-[2px]">
                    <AvatarCircle user={group.user} sizeClass="w-12 h-12" />
                  </span>
                </span>
                <span className="text-[11px] font-medium text-text truncate max-w-[68px]">
                  {firstWord}
                </span>
                <span
                  className={`font-mono text-[9px] uppercase tracking-wider leading-none ${
                    hasUnseen ? "text-corona" : "text-muted"
                  }`}
                >
                  {statusText}
                </span>
              </button>
            );
          })}
        </div>

        {/* Empty state when nobody has stories */}
        {!isLoading && !hasStories && (
          <div
            data-stories-empty
            className="rounded-xl bg-void/45 border border-rim px-4 py-3 text-center text-xs text-muted"
          >
            No stories from your friends yet. Share one to get started.
          </div>
        )}
      </div>
    </section>
  );
};

export default StoriesStrip;
