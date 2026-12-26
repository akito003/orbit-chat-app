import { useFriendStore } from "../store/useFriendStore.js";
import ModalDialog from "./ModalDialog.jsx";
import { formatConversationTime } from "../lib/utils.js";
import { Check, Clock, Inbox, Loader2, Send, UserCheck, X } from "lucide-react";

const FriendRequestsModal = ({ isOpen, onClose }) => {
  const {
    incomingRequests,
    outgoingRequests,
    respondToFriendRequest,
    cancelFriendRequest,
    isLoading,
    actionLoading,
  } = useFriendStore();

  return (
    <ModalDialog isOpen={isOpen} onClose={onClose} labelledBy="friend-requests-title">
      <div className="bg-surface border border-rim rounded-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="p-4 border-b border-rim flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-violet/15 border border-violet/30 flex items-center justify-center">
              <UserCheck className="w-4 h-4 text-violet-300" />
            </div>
            <div>
              <h1 id="friend-requests-title" className="text-sm font-semibold text-text">
                Friend Requests
              </h1>
              <p className="text-xs text-muted">
                Manage incoming and sent requests
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted hover:text-text hover:bg-void/60 transition-colors cursor-pointer"
            title="Close"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5 scrollbar-thin scrollbar-thumb-rim min-h-[220px]">
          {isLoading && incomingRequests.length === 0 && outgoingRequests.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-muted gap-2">
              <Loader2 className="w-6 h-6 text-violet animate-spin motion-reduce:animate-none" />
              <span className="text-xs font-mono">Loading requests...</span>
            </div>
          ) : (
            <>
              {/* Incoming */}
              <section aria-labelledby="incoming-requests-heading">
                <div className="flex items-center justify-between mb-2">
                  <h2
                    id="incoming-requests-heading"
                    className="text-[11px] font-mono uppercase tracking-wider text-muted flex items-center gap-1.5"
                  >
                    <Inbox className="w-3.5 h-3.5 text-violet-300" />
                    Incoming
                  </h2>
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
                              {req.createdAt ? formatConversationTime(req.createdAt) : "Pending"}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => respondToFriendRequest(reqId, "accept")}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-success hover:bg-success/90 text-void text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                              ) : (
                                <Check className="w-3.5 h-3.5" />
                              )}
                              <span>Accept</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => respondToFriendRequest(reqId, "reject")}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-void/70 hover:bg-danger/15 hover:text-danger border border-rim text-text text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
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
                  <h2
                    id="outgoing-requests-heading"
                    className="text-[11px] font-mono uppercase tracking-wider text-muted flex items-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5 text-muted" />
                    Outgoing
                  </h2>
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
                              <Clock className="w-3 h-3" />
                              <span>Request Sent</span>
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => cancelFriendRequest(user._id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-void/70 hover:bg-void border border-rim text-text text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                            ) : (
                              <X className="w-3.5 h-3.5" />
                            )}
                            <span>Cancel</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </ModalDialog>
  );
};

export default FriendRequestsModal;
