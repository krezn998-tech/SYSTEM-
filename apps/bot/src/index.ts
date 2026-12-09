import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ActivityType,
  Client,
  ChannelType,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  ActionRowBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  StringSelectMenuBuilder,
  type GuildMember,
  type Interaction
} from "discord.js";
import dotenv from "dotenv";
import express from "express";
import http from "node:http";
import { timingSafeEqual } from "node:crypto";
import { Store } from "./store.js";
import { leaderboardEmbed, leaderboardPeriodRow, profileEmbed, successEmbed, systemEmbed, usageEmbed } from "./embed.js";
import { allowed, canModerateMember } from "./permissions.js";
import { applyMessageXp, awardXp } from "./leveling.js";
import {
  handleTicketButton,
  handleTicketClaimKeyword,
  handleTicketSelect,
  handleTicketUserSelect,
  refreshTicketTemplatePanels
} from "./tickets.js";
import {
  handleTicketTemplateButton,
  handleTicketTemplateChannelSelect,
  handleTicketTemplateModal,
  handleTicketTemplateRoleSelect,
  handleTicketTemplateSelect,
  handleTicketTemplateStyleSelect
} from "./ticket-manager.js";
import { makeSettingsEdit, rollbackSettings } from "./ai-config-edit.js";
import { appliedEditReport, createPendingEdit, processEditDecision, proposalButtons, proposalMessage } from "./edit-approval.js";
import { logGuildEvent } from "./logging.js";
import { changeMemberRole, toggleMemberRole } from "./roles.js";
import { handlePrefixMessage } from "./prefix.js";
import {
  handleSettingsButton,
  handleSettingsChannelSelect,
  handleSettingsModal,
  handleSettingsRoleSelect,
  handleSettingsSelect,
  handleSettingsUserSelect,
  settingsDashboard
} from "./settings-panel.js";

dotenv.config({ path: resolve(dirname(fileURLToPath(import.meta.url)), "../../../.env") });

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.DISCORD_CLIENT_ID;
const configuredOwnerId = process.env.BOT_OWNER_ID?.trim();
if (!token) throw new Error("DISCORD_TOKEN is required.");

const botOwnerIds = new Set<string>();
if (configuredOwnerId && /^\d{17,20}$/.test(configuredOwnerId)) botOwnerIds.add(configuredOwnerId);
else if (configuredOwnerId) console.warn("BOT_OWNER_ID is not a valid Discord user ID; ownership will be discovered from the application.");

const store = new Store();
await store.init();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildVoiceStates
  ]
});

function isBotOwner(userId: string) {
  return botOwnerIds.has(userId);
}

async function discoverBotOwners() {
  if (botOwnerIds.size > 0) return;
  try {
    const applicationManager = client.application;
    if (!applicationManager) throw new Error("Discord application information is not available.");
    const application = await applicationManager.fetch();
    const owner = application.owner;
    if (owner && "ownerId" in owner) {
      if (owner.ownerId) botOwnerIds.add(owner.ownerId);
    } else if (owner) {
      botOwnerIds.add(owner.id);
    }
    if (!botOwnerIds.size) console.warn("No bot owner is configured or available from the Discord application; owner-only AI features are disabled.");
  } catch (error) {
    console.error("Could not discover the Discord application owner:", error);
    if (!botOwnerIds.size) console.warn("Set BOT_OWNER_ID to the bot owner's Discord user ID to enable owner-only AI features.");
  }
}

const commands = [
  new SlashCommandBuilder().setName("ping").setDescription("Check bot latency"),
  new SlashCommandBuilder().setName("ai-edit").setDescription("اقترح تعديلًا تجريبيًا للعدّادات والإعدادات")
    .addStringOption((option) => option.setName("request").setDescription("التعديل المطلوب بالعربية").setRequired(true).setMaxLength(4000))
    .addAttachmentOption((option) => option.setName("image").setDescription("صورة تصميم أو فكرة تود تطبيقها").setRequired(false)),
  new SlashCommandBuilder().setName("setting").setDescription("Open the interactive server settings dashboard"),
  new SlashCommandBuilder().setName("points").setDescription("Show the server points leaderboard"),
  new SlashCommandBuilder().setName("profile").setDescription("عرض إحصائيات عضو")
    .addUserOption((option) => option.setName("member").setDescription("العضو؛ اتركه فارغًا لنفسك").setRequired(false)),
  new SlashCommandBuilder().setName("top").setDescription("لوحة الترتيب كاملة"),
  new SlashCommandBuilder().setName("top-month").setDescription("عرض ترتيب XP الشهري"),
  new SlashCommandBuilder().setName("top-day").setDescription("عرض ترتيب XP اليوم"),
  new SlashCommandBuilder().setName("top-week").setDescription("عرض ترتيب XP هذا الأسبوع"),
  new SlashCommandBuilder().setName("points-add").setDescription("إضافة نقاط لعضو")
    .addUserOption((option) => option.setName("member").setDescription("العضو").setRequired(true))
    .addIntegerOption((option) => option.setName("amount").setDescription("عدد النقاط").setRequired(true).setMinValue(1)),
  new SlashCommandBuilder().setName("points-remove").setDescription("خصم نقاط من عضو")
    .addUserOption((option) => option.setName("member").setDescription("العضو").setRequired(true))
    .addIntegerOption((option) => option.setName("amount").setDescription("عدد النقاط").setRequired(true).setMinValue(1)),
  new SlashCommandBuilder().setName("points-reset").setDescription("تصفير نقاط عضو")
    .addUserOption((option) => option.setName("member").setDescription("العضو").setRequired(true)),
  new SlashCommandBuilder().setName("my-points").setDescription("Show your points in this channel"),
  new SlashCommandBuilder().setName("hide").setDescription("Hide this channel from @everyone"),
  new SlashCommandBuilder().setName("unhide").setDescription("Show this channel to @everyone"),
  new SlashCommandBuilder().setName("mute").setDescription("Timeout a member")
    .addUserOption((option) => option.setName("member").setDescription("Member").setRequired(true))
    .addIntegerOption((option) => option.setName("minutes").setDescription("Minutes").setRequired(true).setMinValue(1)),
  new SlashCommandBuilder().setName("timeout").setDescription("Timeout a member")
    .addUserOption((option) => option.setName("member").setDescription("Member").setRequired(true))
    .addIntegerOption((option) => option.setName("minutes").setDescription("Minutes").setRequired(true).setMinValue(1)),
  new SlashCommandBuilder().setName("unmute").setDescription("Remove a member timeout")
    .addUserOption((option) => option.setName("member").setDescription("Member").setRequired(true)),
  new SlashCommandBuilder().setName("untimeout").setDescription("Remove a member timeout")
    .addUserOption((option) => option.setName("member").setDescription("Member").setRequired(true)),
  new SlashCommandBuilder().setName("kick").setDescription("Kick a member")
    .addUserOption((option) => option.setName("member").setDescription("Member").setRequired(true))
    .addStringOption((option) => option.setName("reason").setDescription("Reason")),
  new SlashCommandBuilder().setName("ban").setDescription("Ban a member")
    .addUserOption((option) => option.setName("member").setDescription("Member").setRequired(true))
    .addStringOption((option) => option.setName("reason").setDescription("Reason")),
  new SlashCommandBuilder().setName("warn").setDescription("Warn a member")
    .addUserOption((option) => option.setName("member").setDescription("Member").setRequired(true))
    .addStringOption((option) => option.setName("reason").setDescription("Reason").setRequired(true)),
  new SlashCommandBuilder().setName("warnings").setDescription("List a member's warnings")
    .addUserOption((option) => option.setName("member").setDescription("Member")),
  new SlashCommandBuilder().setName("role").setDescription("تبديل رتبة عضو: يعطى من لا يملكها ويزال ممن يملكها")
    .addStringOption((option) => option.setName("action").setDescription("اختياري: إضافة أو إزالة صريحة").setRequired(false).addChoices({ name: "إضافة", value: "add" }, { name: "إزالة", value: "remove" }))
    .addUserOption((option) => option.setName("member").setDescription("العضو").setRequired(true))
    .addRoleOption((option) => option.setName("role").setDescription("الرتبة").setRequired(true)),
  new SlashCommandBuilder().setName("lock").setDescription("Lock this text channel"),
  new SlashCommandBuilder().setName("unlock").setDescription("Unlock this text channel"),
  new SlashCommandBuilder().setName("nickname").setDescription("Change a member's nickname")
    .addUserOption((option) => option.setName("member").setDescription("Member").setRequired(true))
    .addStringOption((option) => option.setName("name").setDescription("New nickname").setRequired(true).setMaxLength(32)),
];

const rest = new REST({ version: "10" }).setToken(token);

client.once("clientReady", () => {
  void (async () => {
    console.log(`SYSTEM bot connected as ${client.user?.tag}`);
    await discoverBotOwners();
    const applicationId = client.user?.id;
    if (!applicationId) throw new Error("Discord did not provide the bot application ID.");
    if (clientId && client.user?.id !== clientId) {
      console.warn("DISCORD_CLIENT_ID does not match this bot; slash commands will use the connected bot ID. Fix it for dashboard OAuth and invites.");
    }
    if (client.guilds.cache.size === 0) {
      console.warn("SYSTEM bot is not in any Discord servers; invite it with the bot and applications.commands scopes.");
    }
    for (const guild of client.guilds.cache.values()) {
      await rest.put(Routes.applicationGuildCommands(applicationId, guild.id), { body: commands });
      console.log(`Registered ${commands.length} slash commands in ${guild.name} (${guild.id})`);
    }
    client.user?.setPresence({ activities: [{ name: "SYSTEM Dashboard", type: ActivityType.Watching }], status: "online" });
    console.log(`SYSTEM bot ready as ${client.user?.tag}`);
  })().catch((error: unknown) => console.error("Failed to register Discord slash commands:", error));
});

const voiceXpTimers = new Map<string, NodeJS.Timeout>();
client.on("voiceStateUpdate", (before, after) => {
  const member = after.member ?? before.member;
  if (!member || member.user.bot) return;
  const key = `${member.guild.id}:${member.id}`;
  if (!after.channelId) {
    const timer = voiceXpTimers.get(key);
    if (timer) clearInterval(timer);
    voiceXpTimers.delete(key);
    return;
  }
  if (!before.channelId && after.channelId) {
    const timer = setInterval(() => {
      void (async () => {
        const settings = await store.getGuild(member.guild.id);
        if (!settings.modules.levels || settings.levelSettings.voiceXpPerMinute <= 0 || !member.voice.channelId) return;
        await awardXp(client, store, member.guild.id, member.id, settings.levelSettings.voiceXpPerMinute, member.voice.channelId);
      })().catch((error: unknown) => {
        console.error("Failed to add voice XP:", error);
      });
    }, 60_000);
    voiceXpTimers.set(key, timer);
  }
});

client.on("messageCreate", (message) => {
  void processEditDecision(store, botOwnerIds, message).then(async (handled) => {
    if (handled) return;
    if (await handleTicketClaimKeyword(message, store)) return;
    await Promise.all([
      applyMessageXp(client, store, message),
      handlePrefixMessage(client, store, message)
    ]);
  }).catch(async (error: unknown) => {
    console.error("Failed to process prefix command:", error);
    if (message.guild) await message.reply("تعذر تنفيذ الأمر بسبب خطأ أو نقص في صلاحيات البوت.").catch((replyError: unknown) => console.error("Could not notify command author:", replyError));
  });
});

client.on("guildMemberAdd", (member) => {
  void (async () => {
    const settings = await store.getGuild(member.guild.id);
    if (settings.welcomeChannelId) {
      const channel = await member.guild.channels.fetch(settings.welcomeChannelId);
      if (!channel?.isTextBased() || !("send" in channel)) throw new Error(`Welcome channel ${settings.welcomeChannelId} is unavailable.`);
      const template = settings.embeds.welcome;
      const color = template?.color && /^#[\da-f]{6}$/i.test(template.color) ? Number.parseInt(template.color.slice(1), 16) : 0x5865f2;
      await channel.send({
        content: `<@${member.id}>`,
        embeds: [systemEmbed(template?.title || "مرحبًا بك في السيرفر", (template?.description || "أهلًا {user} في {server}!")
          .replaceAll("{user}", `<@${member.id}>`)
          .replaceAll("{server}", member.guild.name), color)]
      });
    }
    await logGuildEvent(member.guild, store, "عضو جديد", `${member.user.tag} انضم إلى السيرفر.`);
  })().catch((error: unknown) => console.error("Failed to process member join:", error));
});
client.on("guildMemberRemove", (member) => {
  void logGuildEvent(member.guild, store, "مغادرة عضو", `${member.user.tag} غادر السيرفر.`, 0xed4245).catch(console.error);
});
client.on("messageDelete", (message) => {
  if (!message.guild || message.author?.bot) return;
  void logGuildEvent(message.guild, store, "حذف رسالة", `الكاتب: ${message.author?.tag ?? "غير معروف"}\nالقناة: ${message.channel}\n${message.content || "لا يوجد محتوى نصي"}`, 0xed4245).catch(console.error);
});
client.on("messageUpdate", (oldMessage, newMessage) => {
  if (!newMessage.guild || newMessage.author?.bot || oldMessage.content === newMessage.content) return;
  void logGuildEvent(newMessage.guild, store, "تعديل رسالة", `الكاتب: ${newMessage.author?.tag ?? "غير معروف"}\nالقناة: ${newMessage.channel}\nقبل: ${oldMessage.content || "غير متاح"}\nبعد: ${newMessage.content || "غير متاح"}`).catch(console.error);
});

const activeInteractions = new Set<string>();
client.on("interactionCreate", async (interaction: Interaction) => {
  if (!interaction.isChatInputCommand()) {
    const customId = "customId" in interaction ? interaction.customId : interaction.id;
    const interactionKey = `${interaction.user.id}:${customId}`;
    if (activeInteractions.has(interactionKey)) {
      if (interaction.isRepliable()) await interaction.reply({ content: "جارٍ معالجة الطلب السابق، انتظر لحظة.", flags: MessageFlags.Ephemeral });
      return;
    }
    activeInteractions.add(interactionKey);
    try {
      if (interaction.isButton()) {
        if (interaction.customId.startsWith("ai-edit:")) {
          if (!isBotOwner(interaction.user.id)) {
            await interaction.reply({ content: "هذا المقترح مخصص لمالك البوت.", flags: MessageFlags.Ephemeral });
            return;
          }
          const [, action, proposalId] = interaction.customId.split(":");
          if (!["approve", "reject", "edit"].includes(action)) {
            await interaction.reply({ content: "زر غير صالح.", flags: MessageFlags.Ephemeral });
            return;
          }
          if (action === "edit") {
            const modal = new ModalBuilder()
              .setCustomId(`ai-edit:edit-modal:${proposalId}`)
              .setTitle("تعديل التجربة")
              .addComponents(
                new ActionRowBuilder<TextInputBuilder>().addComponents(
                  new TextInputBuilder()
                    .setCustomId("request")
                    .setLabel("اكتب التعديل المطلوب")
                    .setStyle(TextInputStyle.Paragraph)
                    .setRequired(true)
                    .setMaxLength(4000)
                )
              );
            await interaction.showModal(modal);
            return;
          }
          if (!interaction.guild) {
            await interaction.reply({ content: "هذا الإجراء متاح داخل السيرفر فقط.", flags: MessageFlags.Ephemeral });
            return;
          }
          await interaction.deferReply();
          const before = await store.getGuild(interaction.guild.id);
          const edit = await store.decidePendingEdit(proposalId, interaction.user.id, action === "approve");
          const refreshFailures = action === "approve"
            ? await refreshTicketTemplatePanels(client, edit.proposedSettings.ticketTemplates)
            : [];
          await interaction.editReply(action === "approve"
            ? appliedEditReport(edit.request, before, edit.proposedSettings, refreshFailures)
            : "تم رفض المسودة ولم تتغير الإعدادات.");
        } else if (interaction.customId.startsWith("level-top:")) {
          if (!interaction.guild) return;
          const period = interaction.customId.slice("level-top:".length) as "all" | "month" | "week" | "day";
          const leaders = await store.getLevelLeaderboard(interaction.guild.id, period, 10);
          const entries = period === "all"
            ? leaders.map((leader) => {
                if (!("xp" in leader)) return null;
                return { userId: leader.userId, xp: leader.xp, level: Math.floor(Math.sqrt(leader.xp / 50)) };
              }).filter((entry): entry is { userId: string; xp: number; level: number } => entry !== null)
            : leaders.map((leader) => {
                if ("xp" in leader) return null;
                const xp = period === "day" ? leader.dayXp : period === "week" ? leader.weekXp : leader.monthXp;
                return { userId: leader.userId, xp, level: Math.floor(Math.sqrt(xp / 50)) };
              }).filter((entry): entry is { userId: string; xp: number; level: number } => entry !== null);
          const labels = { all: "الشامل", month: "شهري", week: "أسبوعي", day: "يومي" } as const;
          await interaction.update({ embeds: [leaderboardEmbed("LEADERBOARD", labels[period], entries)], components: [leaderboardPeriodRow()] });
        } else if (interaction.customId.startsWith("ticket-template:")) {
          await handleTicketTemplateButton(interaction, store);
        } else if (interaction.customId.startsWith("setting:")) {
          await handleSettingsButton(interaction, store, isBotOwner);
        } else if (interaction.customId.startsWith("ticket:")) {
          await handleTicketButton(interaction, store);
        }
      } else if (interaction.isStringSelectMenu()) {
        if (interaction.customId.startsWith("ticket-template:button-style:")) {
          await handleTicketTemplateStyleSelect(interaction, store, client);
        } else if (interaction.customId.startsWith("ticket-template:")) {
          await handleTicketTemplateSelect(interaction, store, client);
        } else if (interaction.customId.startsWith("ticket:")) {
          await handleTicketSelect(interaction, store);
        } else if (interaction.customId.startsWith("setting:")) {
          await handleSettingsSelect(interaction, store, isBotOwner);
        }
      } else if (interaction.isRoleSelectMenu()) {
        if (interaction.customId.startsWith("ticket-template:")) await handleTicketTemplateRoleSelect(interaction, store, client);
        else if (interaction.customId.startsWith("setting:")) await handleSettingsRoleSelect(interaction, store);
      } else if (interaction.isUserSelectMenu()) {
        if (interaction.customId.startsWith("setting:role:")) await handleSettingsUserSelect(interaction, store);
        else if (interaction.customId === "ticket:admin-user") await handleTicketUserSelect(interaction, store);
      } else if (interaction.isChannelSelectMenu()) {
        if (interaction.customId.startsWith("ticket-template:")) await handleTicketTemplateChannelSelect(interaction, store, client);
        else if (interaction.customId.startsWith("setting:")) await handleSettingsChannelSelect(interaction, store);
      } else if (interaction.isModalSubmit()) {
        if (interaction.customId.startsWith("ticket-template:")) await handleTicketTemplateModal(interaction, store, client);
        else if (interaction.customId.startsWith("setting:")) await handleSettingsModal(interaction, store, isBotOwner);
      }
    } catch (error) {
      console.error("Failed to process button interaction:", error);
      const message = error instanceof Error ? error.message : "تعذر تنفيذ الطلب.";
      if (interaction.isRepliable()) {
        try {
          if (interaction.deferred || interaction.replied) await interaction.followUp({ content: message, flags: MessageFlags.Ephemeral });
          else await interaction.reply({ content: message, flags: MessageFlags.Ephemeral });
        } catch (responseError) {
          console.error("Could not send interaction error response:", responseError);
        }
      }
    } finally {
      activeInteractions.delete(interactionKey);
    }
    return;
  }

  if (!interaction.guild) {
    await interaction.reply({ embeds: [usageEmbed("/command", "/ping")] });
    return;
  }
  const settings = await store.getGuild(interaction.guild.id);
  const commandModules: Record<string, string> = {
    ban: "moderation",
    kick: "moderation",
    mute: "moderation",
    unmute: "moderation",
    timeout: "moderation",
    untimeout: "moderation",
    warn: "moderation",
    warnings: "moderation",
    lock: "moderation",
    unlock: "moderation",
    nickname: "moderation",
    role: "moderation",
    profile: "levels",
    top: "levels",
    "top-month": "levels",
    "top-day": "levels",
    "top-week": "levels",
    points: "moderation",
    "points-add": "moderation",
    "points-remove": "moderation",
    "points-reset": "moderation",
  };
  const module = commandModules[interaction.commandName];
  if (module && !settings.modules[module]) {
    await interaction.reply({ content: "هذا النظام معطّل من لوحة التحكم." });
    return;
  }
  let member: GuildMember;
  try {
    member = await interaction.guild.members.fetch(interaction.user.id);
  } catch {
    await interaction.reply({ content: "تعذر التحقق من عضويتك في السيرفر." });
    return;
  }
  if (!allowed(member, settings, interaction.commandName)) {
    await interaction.reply({ content: "ليس لديك صلاحية استخدام هذا الأمر." });
    return;
  }

  try {
    switch (interaction.commandName) {
      case "ping":
        await interaction.reply({ embeds: [systemEmbed("SYSTEM", `Latency: **${client.ws.ping}ms**`)] });
        break;
      case "setting":
        await interaction.reply(settingsDashboard(settings));
        break;
      case "ai-edit": {
        if (!isBotOwner(interaction.user.id)) {
          await interaction.reply({ content: "تعديل الذكاء الاصطناعي متاح لمالك البوت فقط.", flags: MessageFlags.Ephemeral });
          break;
        }
        const request = interaction.options.getString("request", true).trim();
        const image = interaction.options.getAttachment("image");
        await interaction.deferReply();
        await interaction.editReply({ content: `تم استلام طلبك${image ? " والصورة المرفقة" : ""}. جارٍ إعداد مسودة تجريبية...` });
        try {
          const proposed = await makeSettingsEdit(settings, request, image?.url, image?.contentType ?? undefined);
          const pending = createPendingEdit(randomUUID(), interaction.guild.id, interaction.user.id, request, proposed);
          await store.createPendingEdit(pending);
          await interaction.editReply({ content: proposalMessage(request, settings, proposed), components: [proposalButtons(pending.id)] });
        } catch (error) {
          const description = error instanceof Error ? error.message : "تعذر إنشاء المسودة التجريبية.";
          await interaction.editReply({ content: `تعذر إنشاء المسودة: ${description}`, components: [] });
        }
        break;
      }
      case "profile": {
        const targetUser = interaction.options.getUser("member") ?? interaction.user;
        const target = await interaction.guild.members.fetch(targetUser.id);
        const [xp, rankData, points, warningsReceived, warningsSent, warnings] = await Promise.all([
          store.getXp(interaction.guild.id, target.id),
          store.getRank(interaction.guild.id, target.id),
          store.getPoints(interaction.guild.id, target.id),
          store.getWarningCount(interaction.guild.id, target.id, false),
          store.getWarningCount(interaction.guild.id, target.id, true),
          store.getWarnings(interaction.guild.id, target.id)
        ]);
        const level = Math.floor(Math.sqrt(xp / 50));
        let openTickets = 0;
        let receivedTickets = 0;
        for (const channel of interaction.guild.channels.cache.values()) {
          if (!("topic" in channel) || !channel.topic) continue;
          if (channel.topic.includes(`ticket-owner:${target.id}`) && !channel.topic.includes("ticket-closed:true")) openTickets++;
          if (channel.topic.includes(`ticket-claimed:${target.id}`)) receivedTickets++;
        }
        const latest = warnings[0];
        const latestActivity = latest
          ? `تحذير · <@${latest.moderatorId}> · <t:${Math.floor(new Date(latest.at).getTime() / 1000)}:R>${latest.reason ? `\n${latest.reason}` : ""}`
          : undefined;
        await interaction.reply({
          embeds: [profileEmbed(target, {
            xp,
            level,
            rank: rankData.rank,
            points,
            warningsReceived,
            warningsSent,
            openTickets,
            receivedTickets,
            latestActivity
          })]
        });
        break;
      }
      case "points": {
        const leaderboard = await store.getPointLeaderboard(interaction.guild.id, 10);
        const lines = leaderboard.map((record, index) => `**${index + 1}.** <@${record.userId}> — **${record.points}** نقطة`);
        await interaction.reply({ embeds: [systemEmbed("لوحة نقاط السيرفر", lines.join("\n") || "لا توجد نقاط مسجلة بعد.")] });
        break;
      }
      case "top":
      case "top-month":
      case "top-day":
      case "top-week": {
        const period = interaction.commandName === "top" ? "all" : interaction.commandName === "top-month" ? "month" : interaction.commandName === "top-day" ? "day" : "week";
        const leaders = await store.getLevelLeaderboard(interaction.guild.id, period, 10);
        const entries = period === "all"
          ? leaders.map((leader) => {
              if (!("xp" in leader)) return null;
              return { userId: leader.userId, xp: leader.xp, level: Math.floor(Math.sqrt(leader.xp / 50)) };
            }).filter((entry): entry is { userId: string; xp: number; level: number } => entry !== null)
          : leaders.map((leader) => {
              if ("xp" in leader) return null;
              const xp = period === "day" ? leader.dayXp : period === "week" ? leader.weekXp : leader.monthXp;
              return { userId: leader.userId, xp, level: Math.floor(Math.sqrt(xp / 50)) };
            }).filter((entry): entry is { userId: string; xp: number; level: number } => entry !== null);
        const labels = { all: "الشامل", month: "شهري", week: "أسبوعي", day: "يومي" } as const;
        await interaction.reply({ embeds: [leaderboardEmbed("LEADERBOARD", labels[period], entries)], components: [leaderboardPeriodRow()] });
        break;
      }
      case "points-add":
      case "points-remove":
      case "points-reset": {
        const target = await interaction.guild.members.fetch(interaction.options.getUser("member", true).id);
        if (!canModerateMember(member, target, interaction.guild.members.me)) throw new Error("لا يمكنك تعديل نقاط عضو رتبته مساوية أو أعلى من رتبتك.");
        const current = await store.getPoints(interaction.guild.id, target.id);
        if (interaction.commandName === "points-reset") {
          await store.setPoints(interaction.guild.id, target.id, 0);
          await interaction.reply({ embeds: [successEmbed("تم تصفير النقاط", `<@${target.id}>`)] });
          break;
        }
        const amount = interaction.options.getInteger("amount", true);
        const next = interaction.commandName === "points-add" ? current + amount : Math.max(0, current - amount);
        await store.setPoints(interaction.guild.id, target.id, next);
        await interaction.reply({ embeds: [successEmbed(interaction.commandName === "points-add" ? "تمت إضافة النقاط" : "تم خصم النقاط", `<@${target.id}> · **${next}** نقطة`)] });
        break;
      }
      case "my-points": {
        const points = await store.getPoints(interaction.guild.id, interaction.user.id);
        await interaction.reply({ embeds: [systemEmbed("نقاطك", `لديك **${points}** نقطة في هذا السيرفر.`)] });
        break;
      }
      case "hide":
      case "unhide": {
        if (interaction.channel?.type !== ChannelType.GuildText && interaction.channel?.type !== ChannelType.GuildAnnouncement) {
          throw new Error("استخدم الأمر داخل قناة نصية.");
        }
        const hidden = interaction.commandName === "hide";
        await interaction.channel.permissionOverwrites.edit(interaction.guild.id, { ViewChannel: hidden ? false : null });
        await logGuildEvent(interaction.guild, store, hidden ? "إخفاء قناة" : "إظهار قناة", `القناة: ${interaction.channel}\nالمنفذ: ${interaction.user}`);
        await interaction.reply({ embeds: [systemEmbed(hidden ? "تم إخفاء القناة" : "تم إظهار القناة", `${interaction.channel}`)] });
        break;
      }
      case "mute":
      case "timeout": {
        const target = interaction.options.getMember("member");
        const minutes = interaction.options.getInteger("minutes", true);
        if (!target || !("timeout" in target)) throw new Error("Invalid member");
        if (!canModerateMember(member, target, interaction.guild.members.me)) throw new Error("لا يمكنك استهداف عضو رتبته مساوية أو أعلى من رتبتك أو رتبة البوت.");
        await target.timeout(minutes * 60_000);
        await logGuildEvent(interaction.guild, store, "إيقاف مؤقت", `العضو: <@${target.id}>\nالمنفذ: ${interaction.user}\nالمدة: ${minutes} دقيقة`);
        await interaction.reply({ embeds: [systemEmbed("تم كتم العضو", `<@${target.id}> لمدة ${minutes} دقيقة`)] });
        break;
      }
      case "unmute":
      case "untimeout": {
        const target = interaction.options.getMember("member");
        if (!target || !("timeout" in target)) throw new Error("Invalid member");
        if (!canModerateMember(member, target, interaction.guild.members.me)) throw new Error("لا يمكنك استهداف عضو رتبته مساوية أو أعلى من رتبتك أو رتبة البوت.");
        await target.timeout(null);
        await logGuildEvent(interaction.guild, store, "فك الإيقاف المؤقت", `العضو: <@${target.id}>\nالمنفذ: ${interaction.user}`);
        await interaction.reply({ embeds: [systemEmbed("تم فك الإيقاف المؤقت", `<@${target.id}>`)] });
        break;
      }
      case "kick": {
        const target = interaction.options.getMember("member");
        if (!target || !("kick" in target)) throw new Error("Invalid member");
        if (!canModerateMember(member, target, interaction.guild.members.me)) throw new Error("لا يمكنك استهداف عضو رتبته مساوية أو أعلى من رتبتك أو رتبة البوت.");
        await target.kick(interaction.options.getString("reason") ?? undefined);
        await logGuildEvent(interaction.guild, store, "طرد عضو", `العضو: <@${target.id}>\nالمنفذ: ${interaction.user}\nالسبب: ${interaction.options.getString("reason") ?? "بدون سبب"}`, 0xed4245);
        await interaction.reply({ embeds: [systemEmbed("تم طرد العضو", `<@${target.id}>`) ] });
        break;
      }
      case "ban": {
        const target = interaction.options.getMember("member");
        if (!target || !("ban" in target)) throw new Error("Invalid member");
        if (!canModerateMember(member, target, interaction.guild.members.me)) throw new Error("لا يمكنك استهداف عضو رتبته مساوية أو أعلى من رتبتك أو رتبة البوت.");
        await target.ban({ reason: interaction.options.getString("reason") ?? undefined });
        await logGuildEvent(interaction.guild, store, "حظر عضو", `العضو: <@${target.id}>\nالمنفذ: ${interaction.user}\nالسبب: ${interaction.options.getString("reason") ?? "بدون سبب"}`, 0xed4245);
        await interaction.reply({ embeds: [systemEmbed("تم حظر العضو", `<@${target.id}>`)] });
        break;
      }
      case "warn": {
        const user = interaction.options.getUser("member", true);
        const reason = interaction.options.getString("reason", true);
        const target = await interaction.guild.members.fetch(user.id);
        if (!canModerateMember(interaction.member as GuildMember, target, interaction.guild.members.me)) throw new Error("لا يمكنك استهداف عضو رتبته مساوية أو أعلى من رتبتك أو رتبة البوت.");
        const warning = await store.addWarning(interaction.guild.id, user.id, interaction.user.id, reason);
        await logGuildEvent(interaction.guild, store, "تحذير عضو", `العضو: <@${user.id}>\nالمنفذ: ${interaction.user}\nالسبب: ${reason}`);
        await interaction.reply({ embeds: [systemEmbed("تم تسجيل التحذير", `<@${user.id}> · #${warning.id.slice(0, 8)}\nالسبب: ${reason}`)] });
        break;
      }
      case "warnings": {
        const user = interaction.options.getUser("member") ?? interaction.user;
        const warnings = await store.getWarnings(interaction.guild.id, user.id);
        await interaction.reply({
          embeds: [systemEmbed("تحذيرات العضو", warnings.length
            ? warnings.map((warning, index) => `**${index + 1}.** ${warning.reason} · <@${warning.moderatorId}> · <t:${Math.floor(new Date(warning.at).getTime() / 1000)}:R>`).join("\n")
            : "لا توجد تحذيرات مسجلة.")]
        });
        break;
      }
      case "lock":
      case "unlock": {
        if (interaction.channel?.type !== ChannelType.GuildText) throw new Error("استخدم الأمر داخل قناة نصية.");
        await interaction.channel.permissionOverwrites.edit(interaction.guild.id, {
          SendMessages: interaction.commandName === "unlock" ? null : false
        });
        await logGuildEvent(interaction.guild, store, interaction.commandName === "lock" ? "قفل قناة" : "فتح قناة", `القناة: ${interaction.channel}\nالمنفذ: ${interaction.user}`);
        await interaction.reply({ embeds: [systemEmbed(interaction.commandName === "lock" ? "تم قفل القناة" : "تم فتح القناة", `${interaction.channel}`)] });
        break;
      }
      case "role": {
        const requestedAction = interaction.options.getString("action") as "add" | "remove" | null;
        const target = await interaction.guild.members.fetch(interaction.options.getUser("member", true).id);
        const role = interaction.options.getRole("role", true);
        if (!("id" in role) || !("guild" in role)) throw new Error("الرتبة غير صالحة.");
        const resolvedRole = await interaction.guild.roles.fetch(role.id);
        if (!resolvedRole) throw new Error("تعذر العثور على الرتبة.");
        const action = requestedAction ?? await toggleMemberRole(member, target, resolvedRole);
        if (requestedAction) await changeMemberRole(member, target, resolvedRole, requestedAction);
        await logGuildEvent(interaction.guild, store, action === "add" ? "إضافة رتبة" : "إزالة رتبة", `العضو: <@${target.id}>\nالرتبة: <@&${resolvedRole.id}>\nالمنفذ: ${interaction.user}`);
        await interaction.reply({ embeds: [systemEmbed(action === "add" ? "تمت إضافة الرتبة" : "تمت إزالة الرتبة", `<@${target.id}> · <@&${resolvedRole.id}>`)] });
        break;
      }
      case "nickname": {
        const target = interaction.options.getMember("member");
        const name = interaction.options.getString("name", true);
        if (!target || !("setNickname" in target)) throw new Error("تعذر العثور على العضو.");
        if (!canModerateMember(member, target, interaction.guild.members.me)) throw new Error("لا يمكنك استهداف عضو رتبته مساوية أو أعلى من رتبتك أو رتبة البوت.");
        await target.setNickname(name);
        await logGuildEvent(interaction.guild, store, "تغيير لقب", `العضو: <@${target.id}>\nالمنفذ: ${interaction.user}\nاللقب الجديد: ${name}`);
        await interaction.reply({ embeds: [systemEmbed("تم تغيير اللقب", `<@${target.id}> → **${name}**`)] });
        break;
      }
      default:
        await interaction.reply({ embeds: [usageEmbed(`/${interaction.commandName}`, `/${interaction.commandName}`)] });
    }
    if (settings.commandUsagePoints > 0) {
      const points = settings.commandPoints[interaction.commandName] ?? settings.commandUsagePoints;
      if (points > 0) await store.addPoints(interaction.guild.id, interaction.user.id, points);
    }
  } catch (error) {
    const description = error instanceof Error ? error.message : "حدث خطأ غير متوقع.";
    if (interaction.deferred || interaction.replied) await interaction.editReply(description);
    else await interaction.reply({ embeds: [systemEmbed("تعذر تنفيذ الطلب", description, 0xed4245)] });
  }
});

const app = express();
app.use(express.json());
app.get("/api/health", (_req, res) => res.json({ ok: true, bot: client.isReady(), uptime: process.uptime() }));
app.use("/api", (req, res, next) => {
  if (req.path === "/health") return next();
  const expected = process.env.BOT_API_KEY;
  const supplied = req.header("x-api-key") ?? "";
  if (!expected || expected.length < 32) return res.status(503).json({ error: "BOT_API_KEY is not configured." });
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);
  if (expectedBuffer.length !== suppliedBuffer.length || !timingSafeEqual(expectedBuffer, suppliedBuffer)) {
    return res.status(401).json({ error: "Unauthorized." });
  }
  next();
});
app.get("/api/status", (_req, res) => res.json({
  ok: true,
  bot: client.isReady(),
  tag: client.user?.tag ?? null,
  ping: client.ws.ping,
  guilds: client.guilds.cache.size,
  uptime: process.uptime(),
  members: client.guilds.cache.reduce((total, guild) => total + guild.memberCount, 0)
}));
app.get("/api/guilds", (_req, res) => res.json(
  client.guilds.cache.map((guild) => ({
    id: guild.id,
    name: guild.name,
    icon: guild.iconURL(),
    memberCount: guild.memberCount
  }))
));
app.get("/api/guilds/:guildId", async (req, res) => res.json(await store.getGuild(req.params.guildId)));
app.put("/api/guilds/:guildId", async (req, res) => {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    return res.status(400).json({ error: "Settings must be a JSON object." });
  }
  const settings = await store.getGuild(req.params.guildId);
  if (req.body.modules !== undefined) {
    const moduleKeys = ["moderation", "tickets", "levels", "ai"];
    if (
      typeof req.body.modules !== "object" ||
      Array.isArray(req.body.modules) ||
      !Object.entries(req.body.modules).every(([key, value]) => moduleKeys.includes(key) && typeof value === "boolean")
    ) return res.status(400).json({ error: "Invalid modules settings." });
    settings.modules = { ...settings.modules, ...req.body.modules };
  }
  for (const key of ["commandRoles", "aliases", "commandPoints", "levelRewards", "levelXp", "embeds"] as const) {
    if (req.body[key] !== undefined) {
      if (!req.body[key] || typeof req.body[key] !== "object" || Array.isArray(req.body[key])) {
        return res.status(400).json({ error: `Invalid ${key} settings.` });
      }
      settings[key] = req.body[key];
    }
  }
  if (req.body.prefixes !== undefined) {
    const prefixes: unknown = req.body.prefixes;
    if (!Array.isArray(prefixes) || !prefixes.every((prefix: unknown) => typeof prefix === "string" && prefix.length > 0 && prefix.length <= 5)) {
      return res.status(400).json({ error: "Prefixes must be non-empty strings of at most 5 characters." });
    }
    settings.prefixes = [...new Set(prefixes as string[])];
  }
  if (req.body.levelSettings !== undefined) {
    const levelSettings = req.body.levelSettings;
    if (!levelSettings || typeof levelSettings !== "object" || Array.isArray(levelSettings)) {
      return res.status(400).json({ error: "Invalid levelSettings." });
    }
    const cooldownSeconds = levelSettings.cooldownSeconds;
    const minXp = levelSettings.minXp;
    const maxXp = levelSettings.maxXp;
    const messageXpPerMessage = levelSettings.messageXpPerMessage ?? settings.levelSettings.messageXpPerMessage;
    const voiceXpPerMinute = levelSettings.voiceXpPerMinute ?? settings.levelSettings.voiceXpPerMinute;
    if (![cooldownSeconds, minXp, maxXp].every((value) => Number.isInteger(value) && value >= 1 && value <= 3600) || minXp > maxXp) {
      return res.status(400).json({ error: "Level settings must use positive integer values with minXp <= maxXp." });
    }
    if (
      !Number.isInteger(messageXpPerMessage) || messageXpPerMessage < 0 || messageXpPerMessage > 10000 ||
      !Number.isInteger(voiceXpPerMinute) || voiceXpPerMinute < 0 || voiceXpPerMinute > 10000
    ) return res.status(400).json({ error: "Message and voice XP must be integers between 0 and 10000." });
    settings.levelSettings = { ...settings.levelSettings, cooldownSeconds, minXp, maxXp, messageXpPerMessage, voiceXpPerMinute };
  }
  for (const key of ["logChannelId", "welcomeChannelId", "levelUpChannelId"] as const) {
    if (req.body[key] !== undefined) {
      if (typeof req.body[key] !== "string" && req.body[key] !== null) return res.status(400).json({ error: `Invalid ${key}.` });
      settings[key] = req.body[key] || undefined;
    }
  }
  if (req.body.levelUpMessage !== undefined) {
    if (typeof req.body.levelUpMessage !== "string" || req.body.levelUpMessage.length < 1 || req.body.levelUpMessage.length > 1800) {
      return res.status(400).json({ error: "levelUpMessage must be a non-empty string of at most 1800 characters." });
    }
    settings.levelUpMessage = req.body.levelUpMessage;
  }
  for (const key of ["ticketClaimLabel", "ticketCloseLabel"] as const) {
    if (req.body[key] !== undefined) {
      const maxLength = 80;
      if (typeof req.body[key] !== "string" || req.body[key].length < 1 || req.body[key].length > maxLength) {
        return res.status(400).json({ error: `Invalid ${key}.` });
      }
      settings[key] = req.body[key];
    }
  }
  for (const key of ["commandUsagePoints", "ticketClaimPoints"] as const) {
    if (req.body[key] !== undefined) {
      if (!Number.isInteger(req.body[key]) || req.body[key] < 0 || req.body[key] > 100) {
        return res.status(400).json({ error: `Invalid ${key}.` });
      }
      settings[key] = req.body[key];
    }
  }
  await store.setGuild(settings);
  return res.json(settings);
});
app.post("/api/ai-edit", async (req, res) => {
  const requesterId = req.header("x-discord-user-id");
  if (!requesterId || !isBotOwner(requesterId)) return res.status(403).json({ error: "Owner authorization required." });
  const { guildId, request } = req.body as { guildId?: unknown; request?: unknown };
  if (typeof guildId !== "string" || !/^\d{17,20}$/.test(guildId) || typeof request !== "string" || request.length < 1 || request.length > 1000) {
    return res.status(400).json({ error: "A valid guild ID and edit request are required." });
  }
  const current = await store.getGuild(guildId);
  const proposed = await makeSettingsEdit(current, request);
  const pending = createPendingEdit(randomUUID(), guildId, requesterId, request, proposed);
  await store.createPendingEdit(pending);
  try {
    const owner = await client.users.fetch(requesterId);
    await owner.send({ content: proposalMessage(request, current, proposed), components: [proposalButtons(pending.id)] });
  } catch (error) {
    await store.decidePendingEdit(pending.id, requesterId, false);
    throw new Error(`Could not send edit preview to the bot owner: ${error instanceof Error ? error.message : "unknown error"}`);
  }
  return res.status(202).json({ proposalId: pending.id, status: "pending", preview: proposalMessage(request, current, proposed) });
});
app.post("/api/rollback", async (req, res) => {
  const requesterId = req.header("x-discord-user-id");
  if (!requesterId || !isBotOwner(requesterId)) return res.status(403).json({ error: "Owner authorization required." });
  const guildId = req.body?.guildId;
  if (typeof guildId !== "string" || !/^\d{17,20}$/.test(guildId)) return res.status(400).json({ error: "A valid guild ID is required." });
  const current = await store.getGuild(guildId);
  const restored = rollbackSettings(current);
  const pending = createPendingEdit(randomUUID(), guildId, requesterId, "استرجاع نسخة إعدادات سابقة", restored);
  await store.createPendingEdit(pending);
  const owner = await client.users.fetch(requesterId);
  await owner.send({ content: proposalMessage(pending.request, current, restored), components: [proposalButtons(pending.id)] });
  return res.status(202).json({ proposalId: pending.id, status: "pending", preview: proposalMessage(pending.request, current, restored) });
});

const server = http.createServer(app);
const port = Number(process.env.API_PORT || 3001);
server.listen(port, () => console.log(`SYSTEM API listening on ${port}`));

await client.login(token);
