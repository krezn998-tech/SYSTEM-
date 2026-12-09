import { PermissionFlagsBits, type Client, type GuildMember, type Message } from "discord.js";
import type { Store } from "./store.js";

const cooldown = new Map<string, number>();
export async function applyMessageXp(client: Client, store: Store, message: Message) {
  if (!message.guild || message.author.bot) return;
  const settings = await store.getGuild(message.guild.id);
  if (!settings.modules.levels) return;
  if (settings.prefixes.some((prefix) => message.content.startsWith(prefix))) return;
  const key = `${message.guild.id}:${message.author.id}`;
  const now = Date.now();
  if ((cooldown.get(key) ?? 0) > now) return;
  const { cooldownSeconds, messageXpPerMessage } = settings.levelSettings;
  if (messageXpPerMessage <= 0) return;
  cooldown.set(key, now + cooldownSeconds * 1000);

  await awardXp(client, store, message.guild.id, message.author.id, messageXpPerMessage, message.channel.id);
}

export async function awardXp(client: Client, store: Store, guildId: string, userId: string, earned: number, eventChannelId?: string) {
  const settings = await store.getGuild(guildId);
  if (!settings.modules.levels || !Number.isInteger(earned) || earned <= 0) return;
  const score = await store.addXp(guildId, userId, earned);
  const level = Math.floor(Math.sqrt(score / 50));
  const previousLevel = Math.floor(Math.sqrt((score - earned) / 50));
  if (level <= previousLevel) return;
  const guild = client.guilds.cache.get(guildId);
  const member = guild?.members.cache.get(userId) ?? await guild?.members.fetch(userId);
  const reward = settings.levelRewards[String(level)];
  if (reward && member && !member.roles.cache.has(reward)) {
    if (!member.guild.members.me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
      console.error(`Cannot assign level reward role ${reward} in guild ${guildId}: bot lacks ManageRoles.`);
    } else {
      await member.roles.add(reward);
    }
  }
  const destinationId = settings.levelUpChannelId ?? eventChannelId;
  if (!destinationId || !guild) return;
  try {
    const destination = await guild.channels.fetch(destinationId);
    if (!destination?.isTextBased() || !("send" in destination)) return;
    const username = member?.displayName ?? member?.user.username ?? userId;
    const content = formatLevelUpMessage(settings.levelUpMessage, userId, username, level, score);
    await destination.send({ content, allowedMentions: { users: [userId] } });
  } catch (error) {
    console.error(`Could not send level-up announcement in guild ${guildId}:`, error);
  }
}

export function formatLevelUpMessage(template: string, userId: string, username: string, level: number, xp: number) {
  return template
    .replaceAll("{user}", `<@${userId}>`)
    .replaceAll("{username}", username)
    .replaceAll("{level}", String(level))
    .replaceAll("{xp}", String(xp));
}
