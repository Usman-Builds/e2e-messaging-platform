# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

"Privy", intended as an end-to-end encrypted messaging platform. Auth, profile/settings and the friend system are backed by the API. Messaging and calls are still UI mocks (`MessageList` and the sidebar's last-message previews use hardcoded data), and there is no encryption or real-time transport yet.

Two independent npm packages with no root `package.json`: `Code/client` (Next.js 16 App Router, React 19, Tailwind 4, TanStack Query) and `Code/server` (NestJS 11, Prisma 6, PostgreSQL). Run commands from inside the relevant package. `Documents/` holds feature and endpoint specs as `.docx`.

## Commands

### Server (`Code/server`)

```bash
npm run start:dev                      # watch mode
npm run build                          # nest build -> dist/
npm run lint                           # eslint with --fix (modifies files)
npm run format                         # prettier
npm test                               # unit tests (src/**/*.spec.ts)
npx jest app.controller                # single test file (path pattern)
npx jest -t "should return"            # single test by name
npm run test:e2e                       # test/*.e2e-spec.ts
npx prisma migrate dev --name <name>   # create and apply a migration
npx prisma generate                    # regenerate client after schema edits
```

Neither test suite currently passes: `app.controller.spec.ts` expects a stale greeting, and the e2e suite cannot resolve the `src/...` imports used in the controllers because `test/jest-e2e.json` (like the unit config in `package.json`) has no `moduleNameMapper`.

### Client (`Code/client`)

```bash
npm run dev        # http://localhost:3000
npm run build
npm run lint
npx tsc --noEmit   # type check
```

The client has no test setup.

## Environment

- The client runs on port 3000 and calls the API at `NEXT_PUBLIC_API_URL` (`http://localhost:4000`, in `Code/client/.env`).
- The server reads `.env.${NODE_ENV || 'development'}` through `ConfigModule`. `DATABASE_URL` and `PORT=4000` live in the plain `.env`, which Prisma loads; `.env.development` sets `PORT=3000`, so the API's port depends on `.env` taking precedence.
- `src/config/validation.ts` (Joi) only checks the core variables. Google OAuth also needs `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` and `FRONTEND_URL`.
- The CORS origin is hardcoded to `http://localhost:3000` in `main.ts`.
- `JWT_EXPIRES_IN` is passed through `Number()` in `auth.module.ts`, so only a number of seconds takes effect; values like `1d` fall back to 86400.

## Server architecture

- Feature modules live in `src/modules/{auth,user,friend}`, each with controller, service and `dto/`. `PrismaModule` is global and `PrismaService` extends `PrismaClient`.
- `main.ts` applies globally: a `ValidationPipe` with `whitelist` and `forbidNonWhitelisted` (every accepted body field needs a class-validator decorator on its DTO), `HttpExceptionFilter` (error shape `{ statusCode, message, error }`), and a logger interceptor that prints full request bodies and responses.
- Protected controllers use `JwtAuthGuard`; `req.user` is `{ id, email }` from `JwtStrategy`. User IDs are integers.
- Auth is access-token only (the `refreshToken` column is unused). Local register/login return `{ accessToken, user }`; Google OAuth redirects to `${FRONTEND_URL}/auth-success?token=...`.
- Friendship has no table of its own: it is a `FriendRequest` row with status `ACCEPTED`, in either direction. Queries must check both `senderId` and `receiverId`. The unique constraint on `(senderId, receiverId)` means a rejected request blocks re-sending in the same direction.
- `getFriends`, `UserService.update` and `setUsername` return whole `User` rows, including the password hash. Use an explicit `select` (as `getMe` does) for anything returned to clients.
- `generated/prisma` is leftover output; code imports from `@prisma/client`.
- The schema field is spelled `readReciepts`, and the client depends on that name.

## Client architecture

- All source is under `src/`, and the `@/*` alias maps to the package root, so imports read `@/src/...`.
- API calls go through three layers: `endpoints/endpoints.ts` (URLs) → `services/*.service.ts` → components. `endpoints/api.ts` is the axios instance that attaches the bearer token from `localStorage.access_token`. Its 401 handler only logs a warning.
- Server state uses TanStack Query, with keys such as `['friends']` and `['friend-requests']`; invalidate them after mutations. The active `QueryClient` is the one created in `app/providers.tsx` (`lib/queryClient.ts` is not wired in).
- Auth state does not use TanStack Query: `hooks/useAuth.ts` fetches `/users/me` on each mount. `AuthGuard` (applied in `app/(app)/layout.tsx`) redirects to `/login`, or to `/username` while `isUsername` is false. `PublicGuard` is the inverse for signed-out pages.
- `app/(app)/` is the authenticated shell (header and nav). Each section (chats, calls, profile, settings) has its own sidebar layout under `components/<section>/`.
- Theming uses `next-themes` (class strategy, dark by default). Components mostly take colors from `useThemeColors()` (palettes in `styles/theme.ts`) as inline styles, with Tailwind for layout.
- Avatars upload directly from the browser to Cloudinary using an unsigned preset (`utils/cloudinary.ts`). New remote image hosts must be added to `next.config.ts`.
