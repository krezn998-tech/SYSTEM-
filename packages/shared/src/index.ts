export type SystemModule = "moderation" | "tickets" | "levels" | "games" | "ai";

export interface GuildSettings {
  guildId: string;
  modules: Record<SystemModule, boolean>;
  prefixes: string[];
  commandRoles: Record<string, string[]>;
  aliases: Record<string, string[]>;
}
