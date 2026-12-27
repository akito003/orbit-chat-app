import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import { useAuth, AuthenticateWithRedirectCallback } from "@clerk/react";
import { useAuthStore } from "./store/useAuthStore.js";
import { useChatStore } from "./store/useChatStore.js";
import { useFriendStore } from "./store/useFriendStore.js";
import { useStoryStore } from "./store/useStoryStore.js";
import { CALL_STATES, useCallStore } from "./store/useCallStore.js";
import { APP_NAME } from "./lib/brand.js";
import { setAuthTokenGetter } from "./lib/axios.js";
import Navbar from "./components/Navbar.jsx";
import HomePage from "./pages/HomePage.jsx";
import { Spinner } from "./components/ui/index.js";
import { AlertCircle, CheckCircle2, Info, Loader2 } from "lucide-react";

const DiscoverPage = lazy(() => import("./pages/DiscoverPage.jsx"));
const LoginPage = lazy(() => import("./pages/LoginPage.jsx"));
const SignUpPage = lazy(() => import("./pages/SignUpPage.jsx"));
const ProfilePage = lazy(() => import("./pages/ProfilePage.jsx"));
const IncomingCallModal = lazy(() => import("./components/IncomingCallModal.jsx"));
const CallScreen = lazy(() => import("./components/CallScreen.jsx"));

const RouteFallback = () => (
  <div
    role="status"
    aria-live="polite"
    className="flex flex-col items-center justify-center h-dvh bg-void text-muted gap-3"
  >
    <Spinner size="md" label="Loading screen" />
    <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted">
      Loading...
    </span>
  </div>
);

const CallOverlayFallback = () => (
  <div
    role="status"
    aria-live="polite"
    className="fixed top-4 left-1/2 -translate-x-1/2 z-50 glass rounded-full px-4 py-2 flex items-center gap-2 text-xs font-mono text-text shadow-xl"
  >
    <Spinner size="sm" label="Opening call" />
    <span>Connecting call...</span>
  </div>
);

function App() {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const {
    authUser,
    syncAuthUser,
    isCheckingAuth,
    socket,
    clearAuth,
    setGetToken,
  } = useAuthStore();
  const { subscribeToMessages, unsubscribeFromMessages } = useChatStore();
  const {
    getFriends,
    getFriendRequests,
    subscribeToFriendEvents,
    unsubscribeFromFriendEvents,
  } = useFriendStore();
  const {
    subscribeToStoryEvents,
    unsubscribeFromStoryEvents,
  } = useStoryStore();
  const {
    subscribeToCallEvents,
    unsubscribeFromCallEvents,
    registerAudioElement,
    registerRemoteVideoElement,
    status: callStatus,
    mode: callMode,
    remoteCameraOn,
  } = useCallStore();
  const [callUiActivated, setCallUiActivated] = useState(false);

  if (!callUiActivated && callStatus !== CALL_STATES.IDLE) {
    setCallUiActivated(true);
  }

  const remoteAudioRef = useCallback(
    (el) => {
      registerAudioElement(el);
    },
    [registerAudioElement]
  );
  const remoteVideoRef = useCallback(
    (el) => {
      registerRemoteVideoElement(el);
    },
    [registerRemoteVideoElement]
  );
  const showRemoteVideo =
    callMode === "video" &&
    remoteCameraOn &&
    (callStatus === CALL_STATES.CONNECTING || callStatus === CALL_STATES.ACTIVE);

  // Wire Clerk token getter into Axios and Zustand
  useEffect(() => {
    if (getToken) {
      setAuthTokenGetter(getToken);
      setGetToken(getToken);
    }
  }, [getToken, setGetToken]);

  // Synchronize authenticated MongoDB user profile upon Clerk authentication
  useEffect(() => {
    if (isLoaded) {
      if (isSignedIn) {
        syncAuthUser();
      } else {
        clearAuth();
      }
    }
  }, [isLoaded, isSignedIn, syncAuthUser, clearAuth]);

  // Load initial friendship lists when authenticated user profile is ready
  useEffect(() => {
    if (authUser) {
      getFriends();
      getFriendRequests();
    }
  }, [authUser, getFriends, getFriendRequests]);

  // Hook global socket messaging, friendship, story, and voice-call listeners when authenticated user and socket are active
  useEffect(() => {
    if (authUser && socket) {
      subscribeToMessages();
      subscribeToFriendEvents();
      subscribeToStoryEvents();
      subscribeToCallEvents();
    }
    return () => {
      unsubscribeFromMessages();
      unsubscribeFromFriendEvents();
      unsubscribeFromStoryEvents();
      unsubscribeFromCallEvents();
    };
  }, [
    authUser,
    socket,
    subscribeToMessages,
    unsubscribeFromMessages,
    subscribeToFriendEvents,
    unsubscribeFromFriendEvents,
    subscribeToStoryEvents,
    unsubscribeFromStoryEvents,
    subscribeToCallEvents,
    unsubscribeFromCallEvents,
  ]);

  const { pathname } = useLocation();
  const isBooting = !isLoaded || (isSignedIn && isCheckingAuth && !authUser);
  const isShellRoute =
    Boolean(isSignedIn) &&
    (pathname === "/" || pathname === "/discover" || pathname === "/profile");

  return (
    <>
      {isBooting ? (
        <div className="flex flex-col items-center justify-center h-dvh bg-void text-muted gap-3">
          <Loader2 className="w-9 h-9 text-violet animate-spin motion-reduce:animate-none" />
          <p className="text-xs font-mono tracking-wider uppercase text-muted">
            Connecting to {APP_NAME}...
          </p>
        </div>
      ) : (
        <div className="min-h-dvh bg-void text-text flex flex-col antialiased selection:bg-violet/30 selection:text-text">
          {!isShellRoute && <Navbar />}

          <main className="flex-1 flex flex-col">
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                <Route
                  path="/"
                  element={isSignedIn ? <HomePage /> : <Navigate to="/login" />}
                />
                <Route
                  path="/discover"
                  element={isSignedIn ? <DiscoverPage /> : <Navigate to="/login" />}
                />
                <Route
                  path="/signup"
                  element={!isSignedIn ? <SignUpPage /> : <Navigate to="/" />}
                />
                <Route
                  path="/login"
                  element={!isSignedIn ? <LoginPage /> : <Navigate to="/" />}
                />
                <Route
                  path="/profile"
                  element={isSignedIn ? <ProfilePage /> : <Navigate to="/login" />}
                />
                <Route
                  path="/sso-callback"
                  element={<AuthenticateWithRedirectCallback />}
                />
              </Routes>
            </Suspense>
          </main>

          {callUiActivated && (
            <Suspense fallback={<CallOverlayFallback />}>
              <IncomingCallModal />
              <CallScreen />
            </Suspense>
          )}

          <Toaster
            position="top-center"
            toastOptions={{
              style: {
                background: "var(--color-surface)",
                color: "var(--color-text)",
                border: "1px solid var(--color-rim)",
              },
              blank: {
                icon: <Info className="w-4 h-4 text-violet-300 shrink-0" aria-hidden="true" />,
              },
              success: {
                icon: <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />,
                iconTheme: {
                  primary: "var(--color-success)",
                  secondary: "var(--color-void)",
                },
              },
              error: {
                icon: <AlertCircle className="w-4 h-4 text-danger shrink-0" aria-hidden="true" />,
                iconTheme: {
                  primary: "var(--color-danger)",
                  secondary: "var(--color-text)",
                },
              },
            }}
          />
        </div>
      )}

      <video
        ref={remoteVideoRef}
        autoPlay
        playsInline
        muted
        aria-hidden={!showRemoteVideo}
        className={
          showRemoteVideo
            ? "fixed inset-0 z-40 w-full h-full object-cover bg-void"
            : "hidden"
        }
      />

      <audio
        ref={remoteAudioRef}
        autoPlay
        playsInline
        aria-hidden="true"
        className="hidden"
      />
    </>
  );
}

export default App;
