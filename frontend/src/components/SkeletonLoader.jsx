export const SidebarSkeleton = () => {
  const skeletonContacts = Array(7).fill(null);

  return (
    <aside className="h-full w-20 lg:w-72 border-r border-rim flex flex-col">
      <div className="border-b border-rim w-full p-5">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded bg-surface animate-pulse motion-reduce:animate-none" />
          <div className="hidden lg:block font-medium w-24 h-4 bg-surface rounded animate-pulse motion-reduce:animate-none" />
        </div>
      </div>

      <div className="overflow-y-auto w-full py-3">
        {skeletonContacts.map((_, idx) => (
          <div
            key={idx}
            className="w-full p-3 flex items-center gap-3 animate-pulse motion-reduce:animate-none"
          >
            <div className="relative mx-auto lg:mx-0">
              <div className="w-12 h-12 rounded-full bg-surface" />
            </div>

            <div className="hidden lg:block text-left min-w-0 flex-1">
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
    <div className="flex-1 overflow-y-auto p-4 space-y-4">
      {skeletonMessages.map((_, idx) => (
        <div
          key={idx}
          className={`flex items-start gap-3 ${
            idx % 2 === 0 ? "justify-start" : "justify-end flex-row-reverse"
          }`}
        >
          <div className="w-10 h-10 rounded-full bg-surface animate-pulse motion-reduce:animate-none shrink-0" />
          <div className="space-y-1">
            <div className="h-4 w-16 bg-surface rounded animate-pulse motion-reduce:animate-none mb-1" />
            <div
              className={`h-12 ${
                idx % 2 === 0 ? "w-48" : "w-64"
              } bg-surface rounded-2xl animate-pulse motion-reduce:animate-none`}
            />
          </div>
        </div>
      ))}
    </div>
  );
};
