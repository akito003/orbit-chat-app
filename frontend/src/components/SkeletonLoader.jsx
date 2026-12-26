export const SidebarSkeleton = () => {
  const skeletonContacts = Array(7).fill(null);

  return (
    <aside className="h-full w-full md:w-[280px] lg:w-[340px] border-r border-rim flex flex-col shrink-0">
      <div className="border-b border-rim w-full p-5">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded bg-surface animate-pulse motion-reduce:animate-none" />
          <div className="font-medium w-24 h-4 bg-surface rounded animate-pulse motion-reduce:animate-none" />
        </div>
      </div>

      <div className="overflow-y-auto w-full py-3">
        {skeletonContacts.map((_, idx) => (
          <div
            key={idx}
            className="w-full p-3 flex items-center gap-3 animate-pulse motion-reduce:animate-none"
          >
            <div className="relative shrink-0">
              <div className="w-10 h-10 rounded-full bg-surface" />
            </div>

            <div className="text-left min-w-0 flex-1">
              <div className="h-4 w-32 bg-surface rounded mb-2" />
              <div className="h-3 w-16 bg-surface/60 rounded" />
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
};

export const MessageSkeleton = () => {
  const skeletonMessages = Array(6).fill(null);

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-3" aria-busy="true" aria-label="Loading messages">
      {skeletonMessages.map((_, idx) => (
        <div
          key={idx}
          className={`flex items-end gap-2.5 ${
            idx % 2 === 0 ? "justify-start" : "justify-end"
          }`}
        >
          {idx % 2 === 0 && (
            <div className="w-7 h-7 rounded-full bg-surface border border-rim animate-pulse motion-reduce:animate-none shrink-0" />
          )}
          <div className="space-y-1">
            <div
              className={`h-12 ${
                idx % 2 === 0
                  ? "w-48 bubble-glass rounded-[22px] rounded-bl-[6px]"
                  : "w-64 bg-outgoing border border-violet/30 rounded-[22px] rounded-br-[6px]"
              } animate-pulse motion-reduce:animate-none`}
            />
          </div>
        </div>
      ))}
    </div>
  );
};
