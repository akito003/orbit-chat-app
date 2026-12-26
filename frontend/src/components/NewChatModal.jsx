import { useState } from "react";
import { useChatStore } from "../store/useChatStore.js";
import ModalDialog from "./ModalDialog.jsx";
import DiscoverPeoplePanel from "./DiscoverPeoplePanel.jsx";
import { APP_NAME } from "../lib/brand.js";
import { Users, X } from "lucide-react";

const NewChatModal = ({ isOpen, onClose }) => {
  const [resetSignal, setResetSignal] = useState(0);
  const { startConversationWithUser } = useChatStore();

  const handleClose = () => {
    setResetSignal((n) => n + 1);
    onClose();
  };

  const handleMessageFriend = (user) => {
    startConversationWithUser(user);
    handleClose();
  };

  return (
    <ModalDialog isOpen={isOpen} onClose={handleClose} labelledBy="discover-people-title">
      <div className="bg-surface border border-rim rounded-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Modal Header */}
        <div className="p-4 border-b border-rim flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-violet/15 border border-violet/30 flex items-center justify-center">
              <Users className="w-4 h-4 text-violet-300" aria-hidden="true" />
            </div>
            <div>
              <h1 id="discover-people-title" className="text-sm font-semibold text-text">
                Discover People
              </h1>
              <p className="text-xs text-muted">
                Find people on {APP_NAME} and send friend requests
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-muted hover:text-text hover:bg-void/60 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
            title="Close"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Reusable Discover People body (Accept, Add Friend, Request Sent, Message) */}
        <DiscoverPeoplePanel
          key={resetSignal}
          isActive={isOpen}
          autoFocus={isOpen}
          onMessageFriend={handleMessageFriend}
          listClassName="min-h-[240px]"
        />
      </div>
    </ModalDialog>
  );
};

export default NewChatModal;
