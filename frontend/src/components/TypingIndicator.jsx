import { Sparkles } from "lucide-react";

const avatarFallback = (user) =>
  (user?.fullName || "User").charAt(0).toUpperCase();

const TypingIndicator = ({ show, variant = "friend", user }) => {
  const isAi = variant === "ai";
  const dotColor = isAi ? "bg-violet-400" : "bg-indigo-400";

  return (
    <div
      data-typing-indicator={variant}
      className="motion-collapse"
      data-open={show ? "true" : "false"}
      aria-hidden={!show}
      inert={!show}
    >
      <div className="motion-collapse__inner">
        <div className="flex items-center gap-2.5 mb-3">
          <div className="shrink-0">
            {isAi ? (
              <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-violet-600 via-indigo-600 to-fuchsia-500 flex items-center justify-center shadow-sm">
                <Sparkles className="w-3.5 h-3.5 text-white" aria-hidden="true" />
              </div>
            ) : user?.profilePic ? (
              <img
                src={user.profilePic}
                alt={user.fullName}
                className="w-7 h-7 rounded-full object-cover border border-zinc-800"
              />
            ) : (
              <div className="w-7 h-7 rounded-full bg-indigo-600/20 text-indigo-300 border border-indigo-500/20 flex items-center justify-center font-bold text-xs">
                {avatarFallback(user)}
              </div>
            )}
          </div>

          <div
            className={`px-4 py-2.5 rounded-2xl bg-zinc-800/80 border text-xs text-zinc-400 flex items-center gap-2 ${
              isAi ? "border-violet-500/20" : "border-zinc-700/40"
            }`}
          >
            <span className={`typing-dot w-1.5 h-1.5 rounded-full ${dotColor}`} />
            <span className={`typing-dot w-1.5 h-1.5 rounded-full ${dotColor}`} />
            <span className={`typing-dot w-1.5 h-1.5 rounded-full ${dotColor}`} />
            {isAi && (
              <span className="ml-1 text-zinc-400 text-xs">
                Tuesday is typing...
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default TypingIndicator;
