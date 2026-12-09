import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  MessageFlags,
  ModalBuilder,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  UserSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ChannelSelectMenuInteraction,
  type ModalSubmitInteraction,
  type RoleSelectMenuInteraction,
  type StringSelectMenuInteraction,
  type UserSelectMenuInteraction
} from "discord.js";
import { GoogleGenerativeAIAbortError } from "@google/generative-ai";
import { randomUUID } from "node:crypto";
import { systemEmbed } from "./embed.js";
import { allowed } from "./permissions.js";
import { ticketManagementPanel } from "./ticket-manager.js";
import type { GuildSettings, Store } from "./store.js";
import { makeSettingsEdit, rollbackSettings } from "./ai-config-edit.js";
import { createPendingEdit, proposalButtons, proposalMessage } from "./edit-approval.js";
import { changeMemberRole } from "./roles.js";

const editableCommands = [
  ["ping", "فحص الاتصال"],
  ["ban", "حظر"],
  ["kick", "طرد"],
  ["timeout", "تايم أوت"],
  ["untimeout", "فك التايم أوت"],
  ["close-ticket", "إغلاق التكت"],
  ["delete-ticket", "حذف التكت"],
  ["warn", "تحذير"],
  ["warnings", "عرض التحذيرات"],
  ["clear", "مسح الرسائل"],
  ["lock", "قفل القناة"],
  ["unlock", "فتح القناة"],
  ["hide", "إخفاء القناة"],
  ["unhide", "إظهار القناة"],
  ["points", "عرض النقاط"],
  ["points-add", "إضافة نقاط"],
  ["points-remove", "خصم نقاط"],
  ["points-reset", "تصفير نقاط"],
  ["my-points", "عرض نقاطي"],
  ["profile", "بطاقة إحصائيات العضو"],
  ["top", "توب شامل"],
  ["top-month", "توب الشهر"],
  ["top-day", "توب اليوم"],
  ["top-week", "توب الأسبوع"],
  ["nickname", "تغيير اللقب"],
  ["role", "إضافة أو إزالة رتبة"],
  ["setting", "لوحة الإعدادات"]
];

export function ticketSettingsPanel(settings: GuildSettings) {
  return {
    embeds: [systemEmbed(
      "إدارة التكتات",
      `**الاستلام:** \`${settings.ticketClaimKeyword}\` · **النقاط:** ${settings.ticketClaimPoints}\n\nخصص القوالب، صلاحيات الطاقم، وقواعد الكتابة بعد الاستلام من هذه القائمة.`
    )],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("setting:ticket-templates").setLabel("التكتات والقوالب").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId("setting:ticket-claim-config").setLabel("كلمة ونقاط الاستلام").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("setting:ticket-claim-roles").setLabel("رتب الاستلام").setStyle(ButtonStyle.Secondary)
      ),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("setting:ticket-owner-help").setLabel("رتب المساعدة والأونر").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("setting:ticket-help-roles").setLabel("رتب الإدارة").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("setting:ticket-after-claim").setLabel("الكتابة بعد الاستلام").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("setting:home").setLabel("القائمة الرئيسية").setStyle(ButtonStyle.Secondary)
      )
    ]
  };
}

function settingsChannelsPanel(settings: GuildSettings) {
  return {
    embeds: [systemEmbed(
      "قنوات النظام",
      `**السجلات:** ${settings.logChannelId ? `<#${settings.logChannelId}>` : "غير محددة"}\n**الترحيب:** ${settings.welcomeChannelId ? `<#${settings.welcomeChannelId}>` : "غير محددة"}\n\nاختر القناة التي تريد ربطها بالنظام.`
    )],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("setting:channel:logs").setLabel("قناة السجلات").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("setting:channel:welcome").setLabel("قناة الترحيب").setStyle(ButtonStyle.Primary)
      ),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("setting:home").setLabel("القائمة الرئيسية").setStyle(ButtonStyle.Secondary)
      )
    ]
  };
}

function commandPermissionsPanel() {
  return {
    embeds: [systemEmbed("صلاحيات الأوامر", "اختر أمرًا لتعيين الرتب المسموح لها باستخدامه. إذا أزلت كل الرتب، يرجع الأمر إلى صلاحيات Discord الافتراضية.")],
    components: [
      commandSelector(),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("setting:aliases").setLabel("إدارة الاختصارات").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("setting:home").setLabel("القائمة الرئيسية").setStyle(ButtonStyle.Secondary)
      )
    ]
  };
}

async function pointsSettingsPanel(store: Store, guildId: string, settings: GuildSettings) {
  const leaderboard = await store.getPointLeaderboard(guildId, 10);
  const lines = leaderboard.map((record, index) => `**${index + 1}.** <@${record.userId}> — **${record.points}** نقطة`);
  return {
    embeds: [systemEmbed(
      "النقاط والمكافآت",
      `**أعلى الأعضاء نقاطًا**\n${lines.join("\n") || "لا توجد نقاط مسجلة حتى الآن."}\n\n**الإعدادات الحالية**\nالأمر الافتراضي: **${settings.commandUsagePoints}** نقطة · استلام التكت: **${settings.ticketClaimPoints}** نقطة`
    )],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("setting:points:edit").setLabel("النقاط الافتراضية").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("setting:points:commands").setLabel("نقاط كل أمر").setStyle(ButtonStyle.Primary)
      ),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("setting:home").setLabel("القائمة الرئيسية").setStyle(ButtonStyle.Secondary)
      )
    ]
  };
}

async function levelsSettingsPanel(store: Store, guildId: string, settings: GuildSettings) {
  const [day, week] = await Promise.all([
    store.getLevelLeaderboard(guildId, "day", 5),
    store.getLevelLeaderboard(guildId, "week", 5)
  ]);
  const list = (records: typeof day, field: "dayXp" | "weekXp") =>
    records.map((record, index) => {
      const xp = "xp" in record ? record.xp : field === "dayXp" ? record.dayXp : record.weekXp;
      return `**${index + 1}.** <@${record.userId}> · **${xp} XP**`;
    }).join("\n") || "لا يوجد ترتيب بعد";
  return {
    embeds: [systemEmbed(
      "🏆 نظام اللفل والتوب",
      `**الحالة:** ${settings.modules.levels ? "مفعّل" : "متوقف"}\n**XP الرسالة:** ${settings.levelSettings.messageXpPerMessage} · **XP الدقيقة الصوتية:** ${settings.levelSettings.voiceXpPerMinute} · **الانتظار:** ${settings.levelSettings.cooldownSeconds} ثانية\n**قناة الترقية:** ${settings.levelUpChannelId ? `<#${settings.levelUpChannelId}>` : "نفس قناة الحدث"}\n**رسالة الترقية:** ${settings.levelUpMessage}\n**المتغيرات:** \`{user}\` · \`{username}\` · \`{level}\` · \`{xp}\`\n\n**Top Day**\n${list(day, "dayXp")}\n\n**Top Week**\n${list(week, "weekXp")}`
    )],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("setting:levels:edit-xp").setLabel("نقاط الرسائل والصوت").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId("setting:levels:edit-message").setLabel("رسالة الترقية").setStyle(ButtonStyle.Secondary)
      ),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("setting:levels:alias-day").setLabel("اختصار Top Day").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("setting:levels:alias-week").setLabel("اختصار Top Week").setStyle(ButtonStyle.Secondary)
      ),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("setting:levels:channel").setLabel("روم الترقية").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("setting:levels:preview").setLabel("معاينة الترقية").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("setting:levels:reset-day").setLabel("تصفير Top Day").setStyle(ButtonStyle.Danger)
      ),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("setting:levels:reset-week").setLabel("تصفير Top Week").setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId("setting:module:levels").setLabel(settings.modules.levels ? "تعطيل النظام" : "تفعيل النظام").setStyle(settings.modules.levels ? ButtonStyle.Secondary : ButtonStyle.Success),
        new ButtonBuilder().setCustomId("setting:home").setLabel("رجوع للإعدادات").setStyle(ButtonStyle.Secondary)
      )
    ]
  };
}

export function settingsDashboard(settings: GuildSettings) {
  return {
    embeds: [settingsEmbed(settings)],
    components: [
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId("setting:section")
          .setPlaceholder("إعدادات السيرفر · اختر القسم")
          .addOptions(
            { label: "صلاحيات الأوامر", value: "commands", description: "حدد الرتب المسموح لها بكل أمر", emoji: "🛡️" },
            { label: "البادئة والاختصارات", value: "prefix", description: "خصص طريقة كتابة أوامر البوت", emoji: "⌨️" },
            { label: "الأنظمة", value: "modules", description: "فعّل أو أوقف أنظمة البوت", emoji: "⚙️" },
            { label: "التكتات", value: "tickets", description: "القوالب والاستلام والصلاحيات", emoji: "🎫" },
            { label: "النقاط", value: "points", description: "لوحة النقاط وإعداد مكافآت الأوامر", emoji: "⭐" },
            { label: "نظام اللفل والتوب", value: "levels", description: "XP الرسائل والصوت والترقيات والترتيب", emoji: "🏆" },
            { label: "الرسائل والترحيب", value: "messages", description: "عدّل رسالة الترحيب وشكلها", emoji: "💬" },
            { label: "القنوات والسجلات", value: "channels", description: "حدد قنوات السجلات والترحيب", emoji: "📋" },
            { label: "الذكاء الاصطناعي", value: "ai", description: "مسودات إعدادات بموافقة المالك", emoji: "✨" }
          )
      ),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("setting:aliases").setLabel("إدارة الاختصارات").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("setting:ticket-templates").setLabel("إدارة قوالب التكت").setStyle(ButtonStyle.Primary)
      )
    ]
  };
}

export async function handleSettingsButton(interaction: ButtonInteraction, store: Store, isBotOwner: (userId: string) => boolean = () => false) {
  if (!interaction.guild) return;
  const settings = await store.getGuild(interaction.guild.id);
  if (interaction.customId === "setting:ai-edit") {
    if (!isBotOwner(interaction.user.id)) {
      await interaction.reply({ content: "تعديل الذكاء الاصطناعي متاح لمالك البوت فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    const modal = new ModalBuilder().setCustomId("setting:ai-edit").setTitle("تعديل الذكاء الاصطناعي");
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("request")
          .setLabel("اكتب التعديل المطلوب بالعربية")
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(true)
          .setMaxLength(4000)
      )
    );
    await interaction.showModal(modal);
    return;
  }
  if (interaction.customId === "setting:ai-rollback") {
    if (!isBotOwner(interaction.user.id)) {
      await interaction.reply({ content: "استرجاع الإعدادات متاح لمالك البوت فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    const restored = rollbackSettings(settings);
    const pending = createPendingEdit(randomUUID(), interaction.guild.id, interaction.user.id, "استرجاع نسخة إعدادات سابقة", restored);
    await store.createPendingEdit(pending);
    await interaction.reply({ content: proposalMessage(pending.request, settings, restored), components: [proposalButtons(pending.id)] });
    return;
  }
  if (interaction.customId === "setting:ticket-templates") {
    if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
      await interaction.reply({ content: "إدارة التكتات متاحة لمالك السيرفر أو الإدارة فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.update(ticketManagementPanel());
    return;
  }
  if (interaction.customId === "setting:ticket-settings") {
    await interaction.update(ticketSettingsPanel(settings));
    return;
  }
  if (interaction.customId === "setting:commands") {
    if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
      await interaction.reply({ content: "إعداد صلاحيات الأوامر متاح لإدارة السيرفر فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.update(commandPermissionsPanel());
    return;
  }
  if (interaction.customId === "setting:points-home") {
    if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
      await interaction.reply({ content: "إعداد النقاط متاح لإدارة السيرفر فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.update(await pointsSettingsPanel(store, interaction.guild.id, settings));
    return;
  }
  if (interaction.customId.startsWith("setting:levels:")) {
    if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
      await interaction.reply({ content: "إعداد نظام اللفل متاح لإدارة السيرفر فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    const action = interaction.customId.slice("setting:levels:".length);
    if (action === "edit-xp") {
      const modal = new ModalBuilder().setCustomId("setting:levels:xp-modal").setTitle("نقاط اللفل والانتظار");
      modal.addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("messageXp").setLabel("XP لكل رسالة").setStyle(TextInputStyle.Short).setValue(String(settings.levelSettings.messageXpPerMessage)).setRequired(true)),
        new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("voiceXp").setLabel("XP لكل دقيقة بالصوت").setStyle(TextInputStyle.Short).setValue(String(settings.levelSettings.voiceXpPerMinute)).setRequired(true)),
        new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("cooldown").setLabel("انتظار الرسائل بالثواني").setStyle(TextInputStyle.Short).setValue(String(settings.levelSettings.cooldownSeconds)).setRequired(true))
      );
      await interaction.showModal(modal);
      return;
    }
    if (action === "alias-day" || action === "alias-week") {
      const command = action === "alias-day" ? "top-day" : "top-week";
      const label = action === "alias-day" ? "اختصار Top Day" : "اختصار Top Week";
      const modal = new ModalBuilder().setCustomId(`setting:levels:alias-modal:${command}`).setTitle(label);
      modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("aliases").setLabel("اختصارات مفصولة بفواصل أو أسطر").setStyle(TextInputStyle.Paragraph).setValue((settings.aliases[command] ?? []).join(", ")).setMaxLength(400).setRequired(false)
      ));
      await interaction.showModal(modal);
      return;
    }
    if (action === "edit-message") {
      const modal = new ModalBuilder().setCustomId("setting:levels:message-modal").setTitle("رسالة الترقية");
      modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("message").setLabel("استخدم {user} {username} {level} {xp}").setStyle(TextInputStyle.Paragraph).setValue(settings.levelUpMessage).setMaxLength(1800).setRequired(true)
      ));
      await interaction.showModal(modal);
      return;
    }
    if (action === "channel") {
      await interaction.update({
        embeds: [systemEmbed("روم الترقية", "اختر روم إرسال الترقيات، أو أزل الاختيار لتُرسل في نفس روم الحدث." )],
        components: [
          new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
            new ChannelSelectMenuBuilder().setCustomId("setting:channel-select:level-up").setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(0).setMaxValues(1)
          ),
          new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId("setting:levels:home").setLabel("العودة لنظام اللفل").setStyle(ButtonStyle.Secondary))
        ]
      });
      return;
    }
    if (action === "home") {
      await interaction.update(await levelsSettingsPanel(store, interaction.guild.id, settings));
      return;
    }
    if (action === "preview") {
      const sample = settings.levelUpMessage
        .replaceAll("{user}", `<@${interaction.user.id}>`)
        .replaceAll("{username}", interaction.user.username)
        .replaceAll("{level}", "5")
        .replaceAll("{xp}", "250");
      await interaction.reply({ embeds: [systemEmbed("معاينة الترقية · المستوى 5", sample)], flags: MessageFlags.Ephemeral, allowedMentions: { users: [interaction.user.id] } });
      return;
    }
    if (action === "reset-day" || action === "reset-week") {
      const period = action === "reset-day" ? "day" : "week";
      await store.resetLevelPeriod(interaction.guild.id, period);
      await interaction.update(await levelsSettingsPanel(store, interaction.guild.id, settings));
      return;
    }
  }
  if (interaction.customId === "setting:ticket-claim-roles") {
    await interaction.update({
      embeds: [systemEmbed("رتب استلام التكت", "اختر الرتب المسموح لها بكتابة كلمة الاستلام.")],
      components: [
        new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
          new RoleSelectMenuBuilder().setCustomId("setting:ticket-claim-role").setPlaceholder("ابحث واختر الرتب").setMinValues(0).setMaxValues(25)
        ),
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId("setting:ticket-settings").setLabel("العودة لإعدادات التكت").setStyle(ButtonStyle.Secondary)
        )
      ]
    });
    return;
  }
  if (interaction.customId === "setting:ticket-claim-config") {
    if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
      await interaction.reply({ content: "تعديل إعدادات التكت متاح للإدارة فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    const modal = new ModalBuilder().setCustomId("setting:ticket-claim-config").setTitle("إعداد استلام التكت");
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("keyword").setLabel("كلمة الاستلام").setStyle(TextInputStyle.Short).setValue(settings.ticketClaimKeyword).setMaxLength(32).setRequired(true)
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("points").setLabel("نقاط الاستلام").setStyle(TextInputStyle.Short).setValue(String(settings.ticketClaimPoints)).setMaxLength(3).setRequired(true)
      )
    );
    await interaction.showModal(modal);
    return;
  }
  if (interaction.customId === "setting:ticket-owner-help") {
    await interaction.update({
      embeds: [systemEmbed("رتب مساعدة الأونر", "اختر الرتب التي يُمنشنها البوت عند طلب مساعدة الأونر.")],
      components: [
        new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
          new RoleSelectMenuBuilder().setCustomId("setting:ticket-owner-role").setPlaceholder("ابحث واختر الرتب").setMinValues(0).setMaxValues(25)
        ),
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId("setting:ticket-settings").setLabel("العودة لإعدادات التكت").setStyle(ButtonStyle.Secondary)
        )
      ]
    });
    return;
  }
  if (interaction.customId === "setting:ticket-help-roles") {
    await interaction.update({
      embeds: [systemEmbed("رتب مساعدة الإدارة", "اختر الرتب المسموح لها باستخدام زر مساعدة الإدارة داخل التكت.")],
      components: [
        new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
          new RoleSelectMenuBuilder().setCustomId("setting:ticket-help-role").setPlaceholder("ابحث واختر الرتب").setMinValues(0).setMaxValues(25)
        ),
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId("setting:ticket-settings").setLabel("العودة لإعدادات التكت").setStyle(ButtonStyle.Secondary)
        )
      ]
    });
    return;
  }
  if (interaction.customId === "setting:ticket-after-claim") {
    await interaction.update({
      embeds: [systemEmbed("الكتابة بعد الاستلام", "اختر رتبًا إضافية يسمح لها بالاستمرار في التكت بعد الاستلام.")],
      components: [
        new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
          new RoleSelectMenuBuilder().setCustomId("setting:ticket-after-claim-role").setPlaceholder("ابحث واختر الرتب").setMinValues(0).setMaxValues(25)
        ),
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId("setting:ticket-settings").setLabel("العودة لإعدادات التكت").setStyle(ButtonStyle.Secondary)
        )
      ]
    });
    return;
  }
  if (interaction.customId === "setting:home") {
    await interaction.update(settingsDashboard(settings));
    return;
  }
  if (interaction.customId === "setting:channels-home") {
    await interaction.update(settingsChannelsPanel(settings));
    return;
  }
  if (interaction.customId.startsWith("setting:module:")) {
    if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
      await interaction.reply({ content: "تعديل الإعدادات متاح لإدارة السيرفر فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    const key = interaction.customId.slice("setting:module:".length);
    if (!(key in settings.modules)) throw new Error("النظام غير صالح.");
    settings.modules[key] = !settings.modules[key];
    await store.setGuild(settings);
    if (key === "levels") {
      await interaction.update(await levelsSettingsPanel(store, interaction.guild.id, settings));
      return;
    }
    await interaction.update({
      embeds: [systemEmbed("أنظمة البوت", "اختر النظام لتشغيله أو إيقافه. اللون الأخضر يعني أن النظام مفعّل.")],
      components: moduleControls(settings)
    });
    return;
  }
  if (interaction.customId === "setting:points:edit") {
    if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
      await interaction.reply({ content: "تعديل الإعدادات متاح لإدارة السيرفر فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    const modal = new ModalBuilder().setCustomId("setting:points").setTitle("إعداد نقاط الأوامر");
    const commandPoints = new TextInputBuilder()
      .setCustomId("command")
      .setLabel("نقاط لكل أمر ناجح")
      .setStyle(TextInputStyle.Short)
      .setValue(String(settings.commandUsagePoints))
      .setMaxLength(3)
      .setRequired(true);
    const claimPoints = new TextInputBuilder()
      .setCustomId("claim")
      .setLabel("نقاط استلام التكت")
      .setStyle(TextInputStyle.Short)
      .setValue(String(settings.ticketClaimPoints))
      .setMaxLength(3)
      .setRequired(true);
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(commandPoints),
      new ActionRowBuilder<TextInputBuilder>().addComponents(claimPoints)
    );
    await interaction.showModal(modal);
    return;
  }
  if (interaction.customId === "setting:points:commands") {
    if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
      await interaction.reply({ content: "تعديل الإعدادات متاح للإدارة فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.update({
      embeds: [systemEmbed("نقاط الأوامر", "اختر الأمر لتحديد عدد النقاط التي يحصل عليها عند استخدامه بنجاح.")],
      components: [
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId("setting:point-command")
            .setPlaceholder("اختر أمرًا لضبط نقاطه")
            .addOptions(editableCommands.map(([value, label]) => ({
              label,
              value,
              description: `النقاط الحالية: ${settings.commandPoints[value] ?? settings.commandUsagePoints}`
            })))
        ),
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId("setting:points-home").setLabel("العودة للنقاط").setStyle(ButtonStyle.Secondary)
        )
      ]
    });
    return;
  }
  if (interaction.customId === "setting:aliases") {
    if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
      await interaction.reply({ content: "تعديل الإعدادات متاح لإدارة السيرفر فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.update({
      embeds: [systemEmbed("اختصارات الأوامر", "اختر أمرًا لإضافة اختصاراته أو تعديلها. يمكنك كتابة عدة اختصارات بالعربية أو الإنجليزية.")],
      components: [
        aliasCommandSelector(),
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId("setting:commands").setLabel("صلاحيات الأوامر").setStyle(ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId("setting:home").setLabel("القائمة الرئيسية").setStyle(ButtonStyle.Secondary)
        )
      ]
    });
    return;
  }
  if (interaction.customId === "setting:roles") {
    if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
      await interaction.reply({ content: "إدارة الرتب متاحة للإدارة فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.update({
      embeds: [systemEmbed("إدارة رتب الأعضاء", "اختر الإجراء، ثم حدد العضو والرتبة.\n\n**الخطوات**\n١. إضافة أو إزالة\n٢. اختيار العضو\n٣. اختيار الرتبة")],
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("setting:role-action:add").setLabel("إضافة رتبة").setEmoji("➕").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId("setting:role-action:remove").setLabel("إزالة رتبة").setEmoji("➖").setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId("setting:home").setLabel("الرئيسية").setEmoji("↩️").setStyle(ButtonStyle.Secondary)
      )]
    });
    return;
  }
  if (interaction.customId.startsWith("setting:role-action:")) {
    if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
      await interaction.reply({ content: "إدارة الرتب متاحة للإدارة فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    const action = interaction.customId.slice("setting:role-action:".length);
    if (action !== "add" && action !== "remove") throw new Error("إجراء الرتبة غير صالح.");
    await interaction.update({
      embeds: [systemEmbed(action === "add" ? "إضافة رتبة · ١ من ٣" : "إزالة رتبة · ١ من ٣", "اختر العضو الذي تريد تعديل رتبته.")],
      components: [
        new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
          new UserSelectMenuBuilder()
            .setCustomId(`setting:role-member:${action}`)
            .setPlaceholder("ابحث عن العضو بالاسم")
            .setMinValues(1)
            .setMaxValues(1)
        ),
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId("setting:roles").setLabel("إلغاء والعودة").setStyle(ButtonStyle.Secondary)
        )
      ]
    });
    return;
  }
  if (interaction.customId.startsWith("setting:channel:")) {
    if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
      await interaction.reply({ content: "تعديل الإعدادات متاح لإدارة السيرفر فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    const channelType = interaction.customId.slice("setting:channel:".length);
    if (channelType !== "logs" && channelType !== "welcome") throw new Error("نوع القناة غير صالح.");
    await interaction.update({
      embeds: [systemEmbed(channelType === "logs" ? "قناة السجلات" : "قناة الترحيب", "اختر قناة نصية. أزل الاختيار من القائمة لتعطيل هذا الإعداد.")],
      components: [
        new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
          new ChannelSelectMenuBuilder()
            .setCustomId(`setting:channel-select:${channelType}`)
            .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setMinValues(0)
            .setMaxValues(1)
        ),
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId("setting:channels-home").setLabel("العودة لقنوات النظام").setStyle(ButtonStyle.Secondary)
        )
      ]
    });
    return;
  }
}

export async function handleSettingsSelect(interaction: StringSelectMenuInteraction, store: Store, isBotOwner: (userId: string) => boolean = () => false) {
  if (!interaction.guild) return;
  const settings = await store.getGuild(interaction.guild.id);
  if (interaction.customId === "setting:section") {
    const section = interaction.values[0];
    if (section === "commands") {
      await interaction.update(commandPermissionsPanel());
      return;
    }
    if (section === "prefix") {
      const modal = new ModalBuilder().setCustomId("setting:prefix").setTitle("تعديل بادئة الأوامر");
      const input = new TextInputBuilder()
        .setCustomId("prefixes")
        .setLabel("بادئة أو أكثر، مفصولة بفواصل")
        .setStyle(TextInputStyle.Short)
        .setValue(settings.prefixes.join(", "))
        .setMaxLength(100)
        .setRequired(true);
      modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
      await interaction.showModal(modal);
      return;
    }
    if (section === "modules") {
      await interaction.update({
        embeds: [systemEmbed("أنظمة البوت", "اختر النظام لتشغيله أو إيقافه. اللون الأخضر يعني أن النظام مفعّل.")],
        components: moduleControls(settings)
      });
      return;
    }
    if (section === "tickets") {
      await interaction.update(ticketSettingsPanel(settings));
      return;
    }
    if (section === "points") {
      await interaction.update(await pointsSettingsPanel(store, interaction.guild.id, settings));
      return;
    }
    if (section === "levels") {
      await interaction.update(await levelsSettingsPanel(store, interaction.guild.id, settings));
      return;
    }
    if (section === "messages") {
      const welcome = settings.embeds.welcome ?? { title: "مرحبًا بك", description: "أهلًا {user} في {server}!", color: "#5865f2" };
      const modal = new ModalBuilder().setCustomId("setting:welcome").setTitle("تعديل رسالة الترحيب");
      modal.addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId("title").setLabel("عنوان الإيمبد").setStyle(TextInputStyle.Short).setValue(welcome.title).setMaxLength(256).setRequired(true)
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId("description").setLabel("نص الرسالة").setStyle(TextInputStyle.Paragraph).setValue(welcome.description).setMaxLength(4000).setRequired(true)
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId("color").setLabel("اللون بصيغة #RRGGBB").setStyle(TextInputStyle.Short).setValue(welcome.color).setMaxLength(7).setRequired(true)
        )
      );
      await interaction.showModal(modal);
      return;
    }
    if (section === "channels") {
      await interaction.update(settingsChannelsPanel(settings));
      return;
    }
    if (section === "ai") {
      if (!isBotOwner(interaction.user.id)) {
        await interaction.update({
          embeds: [systemEmbed("الذكاء الاصطناعي", "هذا القسم متاح لمالك البوت فقط.", 0xed4245)],
          components: []
        });
        return;
      }
      await interaction.update({
        embeds: [systemEmbed("الذكاء الاصطناعي", "طلب تعديل إعدادات موجودة أو استرجاع آخر نسخة محفوظة. لن تطبق أي تغييرات قبل الموافقة.")],
        components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId("setting:ai-edit").setLabel("تعديل بالذكاء الاصطناعي").setStyle(ButtonStyle.Primary),
          new ButtonBuilder().setCustomId("setting:ai-rollback").setLabel("استرجاع نسخة").setStyle(ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId("setting:home").setLabel("رجوع").setStyle(ButtonStyle.Secondary)
        )]
      });
    }
    return;
  }
  if (interaction.customId === "setting:command") {
    if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
      await interaction.reply({ content: "تعديل الإعدادات متاح لإدارة السيرفر فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    const command = interaction.values[0];
    const roles = new RoleSelectMenuBuilder()
      .setCustomId(`setting:roles:${command}`)
      .setPlaceholder("ابحث واختر الرتب المسموح لها")
      .setMinValues(0)
      .setMaxValues(25);
    const commandLabel = editableCommands.find(([value]) => value === command)?.[1] ?? command;
    await interaction.update({
      embeds: [systemEmbed(`صلاحيات: ${commandLabel}`, "حدد الرتب التي يمكنها استخدام هذا الأمر. اترك الاختيار فارغًا لاستخدام صلاحيات Discord الافتراضية.")],
      components: [
        new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(roles),
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId("setting:commands").setLabel("قائمة الصلاحيات").setStyle(ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId("setting:home").setLabel("القائمة الرئيسية").setStyle(ButtonStyle.Secondary)
        )
      ]
    });
    return;
  }
  if (interaction.customId === "setting:alias-command") {
    if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
      await interaction.reply({ content: "تعديل الإعدادات متاح لإدارة السيرفر فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    const command = interaction.values[0];
    if (command === "setting" || !editableCommands.some(([value]) => value === command)) throw new Error("الأمر المختار غير صالح.");
    const commandLabel = editableCommands.find(([value]) => value === command)?.[1] ?? command;
    const modal = new ModalBuilder().setCustomId(`setting:alias-edit:${command}`).setTitle(`اختصارات ${commandLabel}`);
    const aliases = new TextInputBuilder()
      .setCustomId("aliases")
      .setLabel("اختصارات مفصولة بفواصل أو أسطر")
      .setStyle(TextInputStyle.Paragraph)
      .setValue((settings.aliases[command] ?? []).join(", ").slice(0, 4000))
      .setMaxLength(4000)
      .setRequired(false);
    modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(aliases));
    await interaction.showModal(modal);
    return;
  }
  if (interaction.customId === "setting:point-command") {
    if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
      await interaction.reply({ content: "تعديل الإعدادات متاح للإدارة فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    const command = interaction.values[0];
    const modal = new ModalBuilder().setCustomId(`setting:point-edit:${command}`).setTitle(`نقاط أمر ${command}`);
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("points")
          .setLabel("النقاط عند الاستخدام الناجح")
          .setStyle(TextInputStyle.Short)
          .setValue(String(settings.commandPoints[command] ?? settings.commandUsagePoints))
          .setMaxLength(3)
          .setRequired(true)
      )
    );
    await interaction.showModal(modal);
  }
}

export async function handleSettingsChannelSelect(interaction: ChannelSelectMenuInteraction, store: Store) {
  if (!interaction.guild || !interaction.customId.startsWith("setting:channel-select:")) return;
  const settings = await store.getGuild(interaction.guild.id);
  if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
    await interaction.reply({ content: "تعديل الإعدادات متاح لإدارة السيرفر فقط.", flags: MessageFlags.Ephemeral });
    return;
  }
  const type = interaction.customId.slice("setting:channel-select:".length);
  const channelId = interaction.values[0];
  if (type === "logs") {
    if (channelId) settings.logChannelId = channelId;
    else delete settings.logChannelId;
  } else if (type === "welcome") {
    if (channelId) settings.welcomeChannelId = channelId;
    else delete settings.welcomeChannelId;
  } else if (type === "level-up") {
    if (channelId) settings.levelUpChannelId = channelId;
    else delete settings.levelUpChannelId;
  } else throw new Error("نوع القناة غير صالح.");
  await store.setGuild(settings);
  await interaction.update(type === "level-up"
    ? await levelsSettingsPanel(store, interaction.guild.id, settings)
    : settingsChannelsPanel(settings));
}

export async function handleSettingsRoleSelect(interaction: RoleSelectMenuInteraction, store: Store) {
  if (!interaction.guild) return;
  const settings = await store.getGuild(interaction.guild.id);
  if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
    await interaction.reply({ content: "تعديل الإعدادات متاح لإدارة السيرفر فقط.", flags: MessageFlags.Ephemeral });
    return;
  }
  if (interaction.customId === "setting:ticket-claim-role") {
    settings.ticketClaimRoleIds = interaction.values;
    await store.setGuild(settings);
    await interaction.update(ticketSettingsPanel(settings));
    return;
  }
  if (interaction.customId === "setting:ticket-owner-role") {
    settings.ticketOwnerRoleIds = interaction.values;
    await store.setGuild(settings);
    await interaction.update(ticketSettingsPanel(settings));
    return;
  }
  if (interaction.customId === "setting:ticket-help-role") {
    settings.ticketHelpRoleIds = interaction.values;
    await store.setGuild(settings);
    await interaction.update(ticketSettingsPanel(settings));
    return;
  }
  if (interaction.customId === "setting:ticket-after-claim-role") {
    settings.ticketAllowedAfterClaimRoleIds = interaction.values;
    await store.setGuild(settings);
    await interaction.update(ticketSettingsPanel(settings));
    return;
  }
  if (interaction.customId.startsWith("setting:role-role:")) {
    const [, , action, userId] = interaction.customId.split(":");
    const roleId = interaction.values[0];
    const role = await interaction.guild.roles.fetch(roleId);
    const target = await interaction.guild.members.fetch(userId);
    if (!role) throw new Error("تعذر العثور على الرتبة.");
    await changeMemberRole(interaction.member as import("discord.js").GuildMember, target, role, action as "add" | "remove");
    await interaction.update({
      embeds: [systemEmbed(action === "add" ? "تمت إضافة الرتبة" : "تمت إزالة الرتبة", `<@&${role.id}> ${action === "add" ? "أضيفت إلى" : "أزيلت من"} <@${target.id}>`)],
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("setting:roles").setLabel("إدارة رتب أخرى").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("setting:home").setLabel("رجوع للإعدادات").setStyle(ButtonStyle.Primary)
      )]
    });
    return;
  }
  if (!interaction.customId.startsWith("setting:roles:")) return;
  const command = interaction.customId.slice("setting:roles:".length);
  if (interaction.values.length) settings.commandRoles[command] = interaction.values;
  else delete settings.commandRoles[command];
  await store.setGuild(settings);
  await interaction.update(commandPermissionsPanel());
}

export async function handleSettingsUserSelect(interaction: UserSelectMenuInteraction, store: Store) {
  if (!interaction.guild || !interaction.customId.startsWith("setting:role-member:")) return;
  const settings = await store.getGuild(interaction.guild.id);
  if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
    await interaction.reply({ content: "إدارة الرتب متاحة للإدارة فقط.", flags: MessageFlags.Ephemeral });
    return;
  }
  const action = interaction.customId.slice("setting:role-member:".length);
  const userId = interaction.values[0];
  await interaction.update({
    embeds: [systemEmbed("اختيار الرتبة · ٢ من ٣", `العضو المحدد: <@${userId}>\nاختر الرتبة التي تريد ${action === "add" ? "إضافتها" : "إزالتها"}.`)],
    components: [
      new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
        new RoleSelectMenuBuilder()
          .setCustomId(`setting:role-role:${action}:${userId}`)
          .setPlaceholder("ابحث عن الرتبة بالاسم")
          .setMinValues(1)
          .setMaxValues(1)
      ),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("setting:roles").setLabel("إلغاء والعودة").setStyle(ButtonStyle.Secondary)
      )
    ]
  });
}

export async function handleSettingsModal(interaction: ModalSubmitInteraction, store: Store, isBotOwner: (userId: string) => boolean = () => false) {
  if (interaction.customId.startsWith("ai-edit:edit-modal:")) {
    if (!interaction.guild || !isBotOwner(interaction.user.id)) {
      await interaction.reply({ content: "تعديل مسودة الذكاء الاصطناعي مخصص لمالك البوت فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    const proposalId = interaction.customId.slice("ai-edit:edit-modal:".length);
    const request = interaction.fields.getTextInputValue("request").trim();
    if (!request) throw new Error("اكتب التعديل المطلوب للتجربة.");
    const settings = await store.getGuild(interaction.guild.id);
    const edit = await store.getLatestPendingEdit(interaction.user.id, interaction.guild.id);
    if (!edit || edit.id !== proposalId) throw new Error("انتهت صلاحية التجربة أو تم مراجعتها بالفعل.");
    await store.decidePendingEdit(edit.id, interaction.user.id, false);
    await interaction.deferReply();
    const revisedRequest = `${edit.request}\nتعديل إضافي: ${request}`;
    const proposed = await makeSettingsEdit(settings, revisedRequest);
    const revised = createPendingEdit(randomUUID(), interaction.guild.id, interaction.user.id, revisedRequest, proposed);
    await store.createPendingEdit(revised);
    await interaction.editReply({ content: proposalMessage(revisedRequest, settings, proposed), components: [proposalButtons(revised.id)] });
    return;
  }
  if (!interaction.guild || !interaction.customId.startsWith("setting:")) return;
  const settings = await store.getGuild(interaction.guild.id);
  if (interaction.customId === "setting:ai-edit") {
    if (!isBotOwner(interaction.user.id)) {
      await interaction.reply({ content: "تعديل الذكاء الاصطناعي متاح لمالك البوت فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    const request = interaction.fields.getTextInputValue("request").trim();
    if (!request) throw new Error("اكتب التعديل المطلوب.");
    await interaction.deferReply();
    await interaction.editReply({ content: `تم استلام طلبك بالذكاء الاصطناعي: **${request.slice(0, 400)}**\nجارٍ تحليله وإعداد مسودة للتعديل؛ قد يستغرق ذلك حتى دقيقة.` });
    let proposed: GuildSettings;
    try {
      proposed = await makeSettingsEdit(settings, request);
    } catch (error) {
      console.error("Failed to generate AI settings proposal:", error);
      const message = error instanceof GoogleGenerativeAIAbortError
        ? "تجاوز Gemini المهلة المحددة (60 ثانية). جرّب طلبًا أقصر أو أعد المحاولة."
        : `تعذر إنشاء المسودة: ${error instanceof Error ? error.message : "حدث خطأ غير متوقع."}`;
      await interaction.editReply({ content: message, components: [] });
      return;
    }
    const pending = createPendingEdit(randomUUID(), interaction.guild.id, interaction.user.id, request, proposed);
    await store.createPendingEdit(pending);
    await interaction.editReply({ content: proposalMessage(request, settings, proposed), components: [proposalButtons(pending.id)] });
    return;
  }
  if (!(await canManageSettings(interaction.guild, interaction.user.id, settings))) {
    await interaction.reply({ content: "تعديل الإعدادات متاح لإدارة السيرفر فقط.", flags: MessageFlags.Ephemeral });
    return;
  }
  if (interaction.customId === "setting:levels:xp-modal") {
    const messageXp = Number(interaction.fields.getTextInputValue("messageXp"));
    const voiceXp = Number(interaction.fields.getTextInputValue("voiceXp"));
    const cooldown = Number(interaction.fields.getTextInputValue("cooldown"));
    if (![messageXp, voiceXp].every((value) => Number.isInteger(value) && value >= 0 && value <= 10000)) {
      throw new Error("XP الرسائل والصوت يجب أن تكون أعدادًا صحيحة بين 0 و10000.");
    }
    if (!Number.isInteger(cooldown) || cooldown < 0 || cooldown > 3600) throw new Error("مدة الانتظار يجب أن تكون بين 0 و3600 ثانية.");
    settings.levelSettings = { ...settings.levelSettings, messageXpPerMessage: messageXp, voiceXpPerMinute: voiceXp, cooldownSeconds: cooldown };
    await store.setGuild(settings);
    await interaction.reply(await levelsSettingsPanel(store, interaction.guild.id, settings));
    return;
  }
  if (interaction.customId.startsWith("setting:levels:alias-modal:")) {
    const command = interaction.customId.slice("setting:levels:alias-modal:".length);
    if (command !== "top-day" && command !== "top-week") throw new Error("اختصار اللفل غير صالح.");
    const aliases = interaction.fields.getTextInputValue("aliases")
      .split(/[,\n]/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (aliases.some((item) => item.length > 32 || /\s/.test(item))) throw new Error("كل اختصار يجب أن يكون كلمة واحدة وبحد أقصى 32 حرفًا.");
    if (aliases.length) settings.aliases[command] = [...new Set(aliases)];
    else delete settings.aliases[command];
    await store.setGuild(settings);
    await interaction.reply(await levelsSettingsPanel(store, interaction.guild.id, settings));
    return;
  }
  if (interaction.customId === "setting:levels:message-modal") {
    const message = interaction.fields.getTextInputValue("message").trim();
    if (!message || message.length > 1800) throw new Error("رسالة الترقية مطلوبة وبحد أقصى 1800 حرف.");
    settings.levelUpMessage = message;
    await store.setGuild(settings);
    await interaction.reply(await levelsSettingsPanel(store, interaction.guild.id, settings));
    return;
  }
  if (interaction.customId === "setting:ticket-claim-config") {
    const keyword = interaction.fields.getTextInputValue("keyword").trim();
    const points = Number(interaction.fields.getTextInputValue("points"));
    if (!keyword || keyword.length > 32 || keyword.includes("\n")) throw new Error("أدخل كلمة استلام واحدة واضحة.");
    if (!Number.isInteger(points) || points < 0 || points > 100) throw new Error("نقاط الاستلام يجب أن تكون عددًا من 0 إلى 100.");
    settings.ticketClaimKeyword = keyword;
    settings.ticketClaimPoints = points;
  } else if (interaction.customId === "setting:prefix") {
    const prefixes = [...new Set(interaction.fields.getTextInputValue("prefixes").split(",").map((value) => value.trim()).filter(Boolean))];
    if (!prefixes.length || prefixes.some((prefix) => prefix.length > 5)) throw new Error("أدخل بادئة واحدة على الأقل، وبحد أقصى 5 أحرف لكل بادئة.");
    settings.prefixes = prefixes;
  } else if (interaction.customId === "setting:points") {
    const commandPoints = Number(interaction.fields.getTextInputValue("command"));
    const claimPoints = Number(interaction.fields.getTextInputValue("claim"));
    if (![commandPoints, claimPoints].every((value) => Number.isInteger(value) && value >= 0 && value <= 100)) {
      throw new Error("يجب أن تكون النقاط أعدادًا صحيحة بين 0 و100.");
    }
    settings.commandUsagePoints = commandPoints;
    settings.ticketClaimPoints = claimPoints;
  } else if (interaction.customId.startsWith("setting:point-edit:")) {
    const command = interaction.customId.slice("setting:point-edit:".length);
    if (!editableCommands.some(([value]) => value === command)) throw new Error("الأمر غير صالح.");
    const points = Number(interaction.fields.getTextInputValue("points"));
    if (!Number.isInteger(points) || points < 0 || points > 100) {
      throw new Error("النقاط يجب أن تكون عددًا صحيحًا بين 0 و100.");
    }
    settings.commandPoints[command] = points;
  } else if (interaction.customId.startsWith("setting:alias-edit:")) {
    const command = interaction.customId.slice("setting:alias-edit:".length);
    if (command === "setting" || !editableCommands.some(([value]) => value === command)) throw new Error("الأمر المختار غير صالح.");
    const aliases = interaction.fields.getTextInputValue("aliases")
      .split(/[,\n]/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (aliases.some((item) => item.length > 32 || /\s/.test(item))) {
      throw new Error("كل اختصار يجب أن يكون كلمة واحدة وبحد أقصى 32 حرفًا.");
    }
    if (aliases.length) settings.aliases[command] = [...new Set(aliases)];
    else delete settings.aliases[command];
  } else if (interaction.customId === "setting:welcome") {
    const title = interaction.fields.getTextInputValue("title").trim();
    const description = interaction.fields.getTextInputValue("description").trim();
    const color = interaction.fields.getTextInputValue("color").trim();
    if (!title || !description || !/^#[\da-f]{6}$/i.test(color)) throw new Error("أدخل عنوانًا ونصًا ولونًا بصيغة #RRGGBB.");
    settings.embeds.welcome = { title, description, color };
  } else {
    return;
  }
  await store.setGuild(settings);
  if (interaction.customId === "setting:ticket-claim-config") {
    await interaction.reply(ticketSettingsPanel(settings));
  } else if (interaction.customId === "setting:points" || interaction.customId.startsWith("setting:point-edit:")) {
    await interaction.reply(await pointsSettingsPanel(store, interaction.guild.id, settings));
  } else if (interaction.customId.startsWith("setting:alias-edit:")) {
    await interaction.reply(commandPermissionsPanel());
  } else {
    await interaction.reply(settingsDashboard(settings));
  }
}

function commandSelector() {
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder().setCustomId("setting:command").setPlaceholder("ابحث عن الأمر واختره").addOptions(
      editableCommands.map(([value, label]) => ({ label, value, description: `الأمر: ${value}` }))
    )
  );
}

function aliasCommandSelector() {
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("setting:alias-command")
      .setPlaceholder("اختر الأمر")
      .addOptions(editableCommands.filter(([value]) => value !== "setting").map(([value, name]) => ({
        label: name,
        value,
        description: value
      })))
  );
}

function moduleControls(settings: GuildSettings) {
  const labels: Record<string, string> = {
    moderation: "الإدارة",
    tickets: "التكتات",
    levels: "المستويات",
    games: "الألعاب",
    ai: "الذكاء الاصطناعي"
  };
  const buttons = Object.entries(settings.modules).map(([key, enabled]) =>
    new ButtonBuilder()
      .setCustomId(`setting:module:${key}`)
      .setLabel(`${labels[key] ?? key}: ${enabled ? "مفعّل" : "متوقف"}`)
      .setStyle(enabled ? ButtonStyle.Success : ButtonStyle.Secondary)
  );
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(buttons.slice(0, 5)),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("setting:home").setLabel("القائمة الرئيسية").setStyle(ButtonStyle.Secondary)
    )
  ];
}

function settingsEmbed(settings: GuildSettings) {
  const moduleLabels: Record<string, string> = {
    moderation: "الإدارة",
    tickets: "التكتات",
    levels: "المستويات",
    games: "الألعاب",
    ai: "الذكاء الاصطناعي"
  };
  const modules = Object.entries(settings.modules)
    .map(([key, enabled]) => `${enabled ? "🟢" : "⚪"} ${moduleLabels[key] ?? key}`)
    .join("  ·  ");
  return systemEmbed(
    "إعدادات السيرفر",
    `اختر القسم من القائمة، ثم اتبع التعليمات الظاهرة.\n\n**البادئة**\n\`${settings.prefixes.join("`, `")}\`\n\n**الأنظمة**\n${modules}\n\n**النقاط**\nالأوامر: **${settings.commandUsagePoints}**  ·  استلام التكت: **${settings.ticketClaimPoints}**`
  );
}

async function canManageSettings(guild: import("discord.js").Guild, userId: string, settings: GuildSettings) {
  if (userId === guild.ownerId) return true;
  const member = await guild.members.fetch(userId);
  return allowed(member, settings, "setting");
}
