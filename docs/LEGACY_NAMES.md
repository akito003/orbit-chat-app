# Legacy "Pulse" names: what was kept and why

The app was called **Pulse** until December 2026. It is now called **Orbit**.

Only **user-facing text** was renamed. It now comes from two constants:

- `frontend/src/lib/brand.js` (`APP_NAME`, `DEFAULT_USER_DISPLAY_NAME`)
- `backend/src/config/brand.js` (`APP_NAME`, `DEFAULT_USER_DISPLAY_NAME`)

Some internal identifiers still say "pulse" **on purpose**. They are tied to
stored data, existing files, or built-in tools. Do not rename them as part of a
cleanup. If you ever must, follow the "If you must change it" column first.

## Identifiers kept on purpose

| Identifier | Where | Why it was kept | What breaks if renamed blindly | If you must change it |
|---|---|---|---|---|
| Cloudinary folder `pulse/messages/<userId>` | `backend/src/controllers/media.controller.js` | Existing uploaded media and the cleanup and verification logic use this prefix | Old files are orphaned, and cleanup or signature checks may stop matching | Make the cleanup and verification code accept both prefixes, then switch new uploads. Old files stay where they are |
| Cloudinary folder `pulse/stories/<userId>` | `backend/src/controllers/media.controller.js` | Keeps story media consistent with the existing `pulse/` Cloudinary folder scheme and cleanup/verification checks | Story verification or cleanup checks stop matching stored `assetFolder` paths | Make verification and cleanup accept both prefixes before changing new uploads |
| Synthetic email `<clerkUserId>@clerk.pulse` | `backend/src/lib/clerkUser.js` | Saved on existing user records (the email field is unique) as a fallback when Clerk gives no email | Duplicate users or unique-index conflicts, and existing users can stop matching | Write a migration that updates stored emails, test it on a backup first, then change the code |
| BroadcastChannel `pulse-unread-sync` | `frontend/src/store/useChatStore.js` | Keeps unread counts in sync between browser tabs | Tabs running different versions stop syncing until they reload | Safe to change. Reload all open tabs afterwards |
| Debug prefix `[PulseCall]` | `frontend/src/lib/callManager.js` | Only a log label | Nothing | Optional |
| Tailwind class `animate-pulse` | `SkeletonLoader.jsx`, `ProfilePage.jsx` | A built-in Tailwind utility, unrelated to the brand | Loading skeletons stop animating | Never rename |
| Docker image tag `pulse` | `README.md` commands | A local tag only | Nothing in the app | Free to change. Update the README commands |
| Code name `pulseTimer` | `frontend/src/lib/ringtone.js` | It names a ringtone burst timer, not the brand. (`PULSE_PATH` and `pulsePathRef` in `AuthImagePanel.jsx` were already renamed to `ORBIT_ELLIPSE_PATH` and `orbitPathRef` when the login hero moved to an orbit animation.) | Nothing | Rename whenever you next touch the ringtone code |
| Test fixtures: `*@pulse.chat` emails, `pulse/messages` assertions, mock URLs | `backend/tests`, `frontend/tests` | They mirror the identifiers above | Tests fail if the identifiers change | Update them in the same change |

## External names (not in the code)

- **Render:** a service's `onrender.com` address is fixed when the service is
  created. Renaming the service does not change it. To get a new address, create
  a new service and delete the old one (this is permanent), or use a custom domain.
- **GitHub repository name:** renaming is safe. GitHub redirects the old address.
  After renaming, update your local remote with `git remote set-url origin <new-url>`
  and check the repository link in Render's service settings.
- **Clerk application name:** it appears in verification emails. Change it in the
  Clerk dashboard when the Orbit version goes live.

## Rules for future changes

1. Anything a user reads should use `APP_NAME` and not a hardcoded string.
2. Anything stored in the database, Cloudinary, or a user's browser keeps its
   old identifier unless there is a migration.
3. Before a rename, search the repo case-insensitively for the old name. Review
   every match and decide whether it is displayed text or a stored identifier.
4. After a rename, run all backend and frontend tests, lint, and the production
   build. Then check the tab title, login, signup, the chat list, the call
   fallback name, and Tuesday's replies.
