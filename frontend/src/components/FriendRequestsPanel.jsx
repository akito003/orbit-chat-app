import { useFriendStore } from "../store/useFriendStore.js";
import { formatConversationTime } from "../lib/utils.js";
import { Check, Clock, Inbox, Loader2, Send, X } from "lucide-react";

const FriendRequestsPanel = ({ className = "" }) => {
  const {
    incomingRequests,
    outgoingRequests,
    respondToFriendRequest,
    cancelFriendRequest,
    isLoading,
    actionLoading,
  } = useFriendStore();

  if (
    isLoading &&
    incomingRequests.length === 0 &&
    outgoingRequests.length === 0
  ) {
    return (
      <div className={`flex flex-col items-center justify-center py-12 text-muted gap-2 ${className}`.trim()}>
        <Loader2
          className="w-6 h-6 text-violet animate-spin motion-reduce:animate-none"
          aria-hidden="true"
        />
        <span className="text-xs font-mono">Loading requests...</span>
      </div>
    );
  }

  return (
    <div className={`space-y-5 ${className}`.trim()}>
      {/* Incoming */}
      <section aria-labelledby="incoming-requests-heading">
        <div className="flex items-center justify-between mb-2">
          <h3
            id="incoming-requests-heading"
            className="text-[11px] font-mono uppercase tracking-wider text-muted flex items-center gap-1.5"
          >
            <Inbox className="w-3.5 h-3.5 text-violet-300" aria-hidden="true" />
            Incoming
          </h3>
          {incomingRequests.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-crimson text-void">
              {incomingRequests.length}
            </span>
          )}
        </div>

        {incomingRequests.length === 0 ? (
          <p className="text-xs text-muted py-3 px-3 rounded-xl bg-void/50 border border-rim">
            No incoming friend requests.
          </p>
        ) : (
          <div className="space-y-2">
            {incomingRequests.map((req) => {
              const reqId = req.requestId || req._id;
              const isBusy = Boolean(actionLoading[`respond:${reqId}`]);
              const user = req.user || {};

              return (
                <div
                  key={reqId}
                  className="p-2.5 rounded-xl bg-void/50 border border-rim flex items-center gap-3"
                >
                  {user.profilePic ? (
                    <img
                      src={user.profilePic}
                      alt={user.fullName}
                      className="w-9 h-9 rounded-full object-cover border border-rim shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-violet/15 text-violet-300 border border-violet/25 flex items-center justify-center font-bold text-xs shrink-0">
                      {user.fullName?.charAt(0)?.toUpperCase() || "U"}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-text truncate">
                      {user.fullName}
                    </p>
                    <p className="text-[11px] text-muted font-mono">
                      {req.createdAt
                        ? formatConversationTime(req.createdAt)
                        : "Pending"}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => respondToFriendRequest(reqId, "accept")}
                      className="inline-flex min-h-[38px] items-center gap-1 px-2.5 py-1.5 rounded-lg bg-success hover:bg-success/90 text-void text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-success"
                    >
                      {isBusy ? (
                        <Loader2
                          className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none"
                          aria-hidden="true"
                        />
                      ) : (
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>Accept</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => respondToFriendRequest(reqId, "reject")}
                      className="inline-flex min-h-[38px] items-center gap-1 px-2.5 py-1.5 rounded-lg bg-void/70 hover:bg-danger/15 hover:text-danger border border-rim text-text text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Reject</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Outgoing */}
      <section aria-labelledby="outgoing-requests-heading">
        <div className="flex items-center justify-between mb-2">
          <h3
            id="outgoing-requests-heading"
            className="text-[11px] font-mono uppercase tracking-wider text-muted flex items-center gap-1.5"
          >
            <Send className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
            Outgoing
          </h3>
          {outgoingRequests.length > 0 && (
            <span className="text-[11px] font-mono text-muted">
              {outgoingRequests.length}
            </span>
          )}
        </div>

        {outgoingRequests.length === 0 ? (
          <p className="text-xs text-muted py-3 px-3 rounded-xl bg-void/50 border border-rim">
            No outgoing friend requests.
          </p>
        ) : (
          <div className="space-y-2">
            {outgoingRequests.map((req) => {
              const reqId = req.requestId || req._id;
              const user = req.user || {};
              const isBusy = Boolean(actionLoading[`cancel:${user._id}`]);

              return (
                <div
                  key={reqId}
                  className="p-2.5 rounded-xl bg-void/50 border border-rim flex items-center gap-3"
                >
                  {user.profilePic ? (
                    <img
                      src={user.profilePic}
                      alt={user.fullName}
                      className="w-9 h-9 rounded-full object-cover border border-rim shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-violet/15 text-violet-300 border border-violet/25 flex items-center justify-center font-bold text-xs shrink-0">
                      {user.fullName?.charAt(0)?.toUpperCase() || "U"}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-text truncate">
                      {user.fullName}
                    </p>
                    <p className="text-[11px] text-muted flex items-center gap-1">
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      <span>Request Sent</span>
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => cancelFriendRequest(user._id)}
                    className="inline-flex min-h-[38px] items-center gap-1 px-2.5 py-1.5 rounded-lg bg-void/70 hover:bg-void border border-rim text-text text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
                  >
                    {isBusy ? (
                      <Loader2
                        className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none"
                        aria-hidden="true"
                      />
                    ) : (
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>Cancel</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

export default FriendRequestsPanel;
