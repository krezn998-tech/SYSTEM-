import { EmbedBuilder, type ColorResolvable, type Guild } from "discord.js";
import type { Store } from "./store.js";

export async function logGuildEvent(
  guild: Guild,
  store: Store,
  title: string,
  description: string,
  color: ColorResolvable = 0x5865f2
) {
  const channelId = (await store.getGuild(guild.id)).logChannelId;
  if (!channelId) return;
  const channel = await guild.channels.fetch(channelId);
  if (!channel?.isTextBased() || !("send" in channel)) {
    console.error(`Configured log channel ${channelId} is unavailable in guild ${guild.id}.`);
    return;
  }
  await channel.send({
    embeds: [new EmbedBuilder().setTitle(title).setDescription(description).setColor(color).setTimestamp()]
  });
}
