import type { DiscordSession } from "./session.js";

interface DiscordGuild {
  id: string;
  name: string;
  icon: string | null;
  permissions: string;
  permissions_new?: string;
  owner: boolean;
}

function canManageGuild(guild: DiscordGuild) {
  const permissions = BigInt(guild.permissions_new ?? guild.permissions);
  const administrator = (permissions & 0x8n) === 0x8n;
  const manageGuild = (permissions & 0x20n) === 0x20n;
  return guild.owner || administrator || manageGuild;
}

export async function manageableGuilds(session: DiscordSession) {
  const response = await fetch("https://discord.com/api/users/@me/guilds", {
    headers: { Authorization: `Bearer ${session.accessToken}` },
    cache: "no-store"
  });
  if (!response.ok) throw new Error("Unable to load Discord guild permissions.");
  const guilds = await response.json() as DiscordGuild[];
  return guilds.filter(canManageGuild).map(({ id, name, icon }) => ({ id, name, icon }));
}

export async function canManageGuildId(session: DiscordSession, guildId: string) {
  return (await manageableGuilds(session)).some((guild) => guild.id === guildId);
}
