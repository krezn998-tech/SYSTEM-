# SYSTEM-

All-in-one Discord bot and Arabic web control panel.

## Packages

- `apps/bot`: discord.js bot, moderation, tickets, levels, games, AI settings editor, and protected HTTP API.
- `apps/dashboard`: Next.js dashboard with Discord OAuth, server authorization, and settings forms.
- `packages/shared`: Shared configuration and types.

## Setup

1. Install Node.js 20.9 or later and run `npm install`.
2. Fill in the Discord application values in `.env`:
   - `DISCORD_TOKEN`
   - `DISCORD_CLIENT_ID` (the application's ID from Developer Portal > General Information, not a server ID; use the token from that same application)
   - `DISCORD_CLIENT_SECRET`
   - `BOT_OWNER_ID` (optional override; otherwise the Discord application/team owner is detected automatically)
3. Keep the generated `SESSION_SECRET` and `BOT_API_KEY` values in `.env`; do not share or commit this file.
4. Add `http://localhost:3000/api/auth/discord/callback` to the Discord application's OAuth2 redirect URLs.
5. Enable the **Server Members**, **Message Content**, and **Guild Voice States** intents in the Discord Developer Portal.
6. Invite the bot to your server with both the `bot` and `applications.commands` scopes. Slash commands are registered when the bot starts.
7. Set `GEMINI_API_KEY` in the project-root `.env` to enable AI configuration edits and story narration. The bot gives a configuration error if this key is missing. `MONGODB_URI` is optional for local testing, but required to persist settings, XP, and warnings across restarts.
8. Start the dashboard and bot with `npm run dev`.

Open [http://localhost:3000](http://localhost:3000). The bot API listens on port `3001`.

## Included features

- Discord OAuth sessions are encrypted in HttpOnly cookies. Dashboard requests are restricted to servers where the signed-in user can manage the server; the bot API requires a separate private API key.
- Moderation includes ban, kick, timeout, warnings, channel lock/unlock, nickname changes, message clear, and action/member/message logs.
- `/setting` → **التكتات** opens the ticket template manager. The seven setup questions are split across a form and menus: template name, support roles, inside/outside text, a Discord category for new tickets, a text channel for the public panel, and button label/style/emoji. Templates persist locally when MongoDB is not configured and in MongoDB otherwise.
- Message and voice XP, cooldowns, level rewards, and XP leaderboard position use MongoDB when configured. `/points` shows the points leaderboard; access to it and channel visibility commands can be restricted by roles in `/setting`.
- `/play` offers Mafia, roulette, number guessing, trivia, tic-tac-toe, and rock-paper-scissors; prefix aliases include `+مافيا`, `+روليت`, `+خمن`, `+معلومات`, `+اكس`, and `+حجر`. Roulette registration lasts 30 seconds, then rounds proceed through buttons. Mafia roles (mafia, doctor, detective, mayor, spy, sniper) and investigation results are private, while night choices and public day votes are shown in the game channel.
- `/stop-game` or `+ايقاف` stops a game in the current channel for its host or a moderator. `/setting` includes an in-Discord role manager for adding/removing roles without a separate role command.
- The default text prefix is `+`; `/setting` opens the interactive server settings panel.
- If MongoDB is not configured, guild settings (including ticket templates) are saved to the ignored `.data/guild-settings.json` file. Bot-owner checks use the Discord application owner/team admins automatically, with `BOT_OWNER_ID` as an optional override.
- Dashboard editing controls are shown only for servers where the signed-in user can manage the server and the bot is installed. The invite button requests the bot permissions required by these features.
- Dashboard configuration covers module toggles, prefixes, aliases, command role IDs, logs/welcome channels, XP settings, welcome embeds, and AI change history. Ticket templates are managed from `/setting` inside Discord.
- `/setting` → **الذكاء الاصطناعي** contains the AI edit and settings rollback controls. The dashboard AI editor also creates a preview proposal. Each proposal is scoped to the selected server and changes only that server's settings; it cannot change bot source code or another server's settings. Ticket edits do not change channel/role IDs. The owner can approve with its button or `+ موافق`, and reject with `+ غير موافق`. Nothing is applied before approval; generated code is never executed.

## Run on an always-on server

The workspace preview is not a public 24/7 host. To deploy, provision an always-on VPS, install Docker Engine and Compose, put `.env` on the server (never in Git), and set:

- `DISCORD_REDIRECT_URI=https://your-domain.example/api/auth/discord/callback`
- `DASHBOARD_URL=https://your-domain.example`
- `API_URL=http://localhost:3001`

Then run `docker compose up -d --build`. Compose restarts the app and MongoDB after process or host restarts; it cannot keep a site online if the VPS itself is stopped. Put an HTTPS reverse proxy such as Caddy or Nginx in front of port `3000`, and allow only HTTPS publicly. The bot API and MongoDB are intentionally not published as host ports.

On a new machine, generate private 32-byte values for `SESSION_SECRET` and `BOT_API_KEY` (for example with `openssl rand -hex 32`), and keep them only in `.env`.