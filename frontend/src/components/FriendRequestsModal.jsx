import ModalDialog from "./ModalDialog.jsx";
import FriendRequestsPanel from "./FriendRequestsPanel.jsx";
import { UserCheck, X } from "lucide-react";

const FriendRequestsModal = ({ isOpen, onClose }) => {
  return (
    <ModalDialog isOpen={isOpen} onClose={onClose} labelledBy="friend-requests-title">
      <div className="bg-surface border border-rim rounded-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="p-4 border-b border-rim flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-violet/15 border border-violet/30 flex items-center justify-center">
              <UserCheck className="w-4 h-4 text-violet-300" aria-hidden="true" />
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
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-muted hover:text-text hover:bg-void/60 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
            title="Close"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Reusable Friend Requests body (Accept, Reject, Cancel) */}
        <div className="flex-1 overflow-y-auto p-4 scrollbar-thin scrollbar-thumb-rim min-h-[220px]">
          <FriendRequestsPanel />
        </div>
      </div>
    </ModalDialog>
  );
};

export default FriendRequestsModal;
