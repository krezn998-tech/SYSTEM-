import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  AttachmentBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
  UserSelectMenuBuilder,
  type ButtonInteraction,
  type GuildMember,
  PermissionFlagsBits,
  type StringSelectMenuInteraction,
  type TextBasedChannel,
  type Guild,
  type TextChannel,
  type Message,
  type UserSelectMenuInteraction
} from "discord.js";
import { systemEmbed } from "./embed.js";
import type { GuildSettings, Store, TicketTemplate } from "./store.js";

const ticketButtonStyles = {
  Primary: ButtonStyle.Primary,
  Secondary: ButtonStyle.Secondary,
  Success: ButtonStyle.Success,
  Danger: ButtonStyle.Danger
} as const;

const standardTicketSections = [
  { id: "support", name: "دعم فني" },
  { id: "complaint", name: "شكوى" },
  { id: "purchase", name: "شراء رتب" }
] as const;

export function normalizedTicketCatalog(template: TicketTemplate) {
  if (!template.catalog.length) {
    return standardTicketSections.map((section) => ({
      ...section,
      staffRoleIds: template.staffRoleIds,
      categoryId: template.categoryId,
      logChannelId: undefined,
      embedTitle: undefined,
      embedDescription: undefined,
      embedColor: undefined,
      imageUrl: undefined
    }));
  }
  const byId = new Map(template.catalog.map((item) => [item.id, item]));
  return standardTicketSections.map((section) => {
    const saved = byId.get(section.id);
    return {
      id: section.id,
      name: saved?.name ?? section.name,
      staffRoleIds: saved?.staffRoleIds ?? template.staffRoleIds,
      categoryId: saved?.categoryId,
      logChannelId: saved?.logChannelId,
      embedTitle: saved?.embedTitle,
      embedDescription: saved?.embedDescription,
      embedColor: saved?.embedColor,
      imageUrl: saved?.imageUrl
    };
  });
}

export function ticketTemplatePanel(template: TicketTemplate) {
  const button = new ButtonBuilder()
    .setCustomId(`ticket:open-template:${template.id}`)
    .setLabel(template.buttonLabel)
    .setStyle(ticketButtonStyles[template.buttonStyle]);
  if (template.buttonEmoji) button.setEmoji(template.buttonEmoji);
  return {
    embeds: [systemEmbed(template.name, template.panelMessage)],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)]
  };
}

export async function refreshTicketTemplatePanel(client: import("discord.js").Client, template: TicketTemplate) {
  if (!template.panelChannelId || !template.panelMessageId) return;
  const channel = await client.channels.fetch(template.panelChannelId);
  if (!channel?.isTextBased() || !("messages" in channel)) throw new Error("قناة لوحة التكت غير متاحة.");
  const message = await channel.messages.fetch(template.panelMessageId);
  await message.edit(ticketTemplatePanel(template));
}

export async function refreshTicketTemplatePanels(client: import("discord.js").Client, templates: TicketTemplate[]) {
  const failed: string[] = [];
  for (const template of templates) {
    try {
      await refreshTicketTemplatePanel(client, template);
    } catch (error) {
      console.error(`Could not refresh the ticket panel for ${template.name}:`, error);
      failed.push(template.name);
    }
  }
  return failed;
}

export async function openTicketFromTemplate(guild: Guild, userId: string, templateId: string, catalogId: string, store: Store) {
  const settings = await store.getGuild(guild.id);
  if (!settings.modules.tickets) throw new Error("نظام التكتات معطّل حاليًا.");
  const template = settings.ticketTemplates.find((item) => item.id === templateId);
  if (!template) throw new Error("قالب التكت غير موجود.");
  const catalogItem = normalizedTicketCatalog(template).find((item) => item.id === catalogId);
  if (!catalogItem) throw new Error("القسم المختار غير صالح.");
  const sectionRoleIds = catalogItem.staffRoleIds ?? template.staffRoleIds;
  const existing = guild.channels.cache.find((candidate) =>
    candidate.type === ChannelType.GuildText &&
    candidate.topic?.includes(`ticket-owner:${userId}`) &&
    !candidate.topic.includes("ticket-closed:true")
  );
  if (existing) throw new Error(`لديك تكت مفتوح بالفعل: ${existing}`);
  settings.ticketCounter = Math.max(0, settings.ticketCounter ?? 0) + 1;
  await store.setGuild(settings);
  const ticketNumber = settings.ticketCounter;
  const sectionCategoryId = catalogItem.categoryId ?? template.categoryId;
  const channel = await guild.channels.create({
    name: `Ticket-${ticketNumber}`,
    type: ChannelType.GuildText,
    parent: sectionCategoryId,
    topic: `ticket-owner:${userId};ticket-template:${template.id};ticket-section:${catalogItem.id};ticket-section-name:${encodeURIComponent(catalogItem.name)};ticket-staff:${sectionRoleIds.join(",")}`,
    permissionOverwrites: [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: userId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
      ...sectionRoleIds.map((id) => ({
        id,
        allow: [PermissionFlagsBits.ViewChannel],
        deny: [PermissionFlagsBits.SendMessages]
      }))
    ]
  });
  const mentions = sectionRoleIds.map((id) => `<@&${id}>`).join(" ");
  const welcome = template.welcomeMessage
    .replaceAll("{user}", `<@${userId}>`)
    .replaceAll("{server}", guild.name)
    .replaceAll("{section}", catalogItem.name);
  try {
    const embedTitle = catalogItem.embedTitle ?? catalogItem.name;
    const embedDescription = catalogItem.embedDescription ?? welcome;
    const embed = systemEmbed(
      embedTitle,
      embedDescription,
      catalogItem.embedColor && /^#[\da-f]{6}$/i.test(catalogItem.embedColor)
        ? Number.parseInt(catalogItem.embedColor.slice(1), 16)
        : undefined
    );
    if (catalogItem.imageUrl) embed.setImage(catalogItem.imageUrl);
    await channel.send({
      content: [mentions, welcome].filter(Boolean).join("\n"),
      allowedMentions: { roles: sectionRoleIds, users: [userId] },
      embeds: [embed],
      components: [ticketControlRow(settings)]
    });
  } catch (error) {
    await channel.delete("Could not post the initial ticket message").catch((cleanupError: unknown) => {
      console.error(`Could not remove incomplete ticket channel ${channel.id}:`, cleanupError);
    });
    throw error;
  }
  return channel;
}

export async function handleTicketClaimKeyword(message: Message, store: Store) {
  if (!message.guild || message.channel.type !== ChannelType.GuildText || message.author.bot) return false;
  if (!message.channel.topic?.includes("ticket-owner:") || message.channel.topic.includes("ticket-closed:true")) return false;
  const settings = await store.getGuild(message.guild.id);
  const keyword = settings.ticketClaimKeyword.trim();
  if (!keyword || message.content.trim() !== keyword) return false;
  if (message.channel.topic.includes("ticket-claimed:")) {
    await message.reply({ content: "تم استلام هذا التكت مسبقًا.", allowedMentions: { repliedUser: false } });
    return true;
  }
  const member = message.member ?? await message.guild.members.fetch(message.author.id);
  const staffRoleIds = ticketStaffRoles(message.channel, settings);
  const canClaim = member.permissions.has(PermissionFlagsBits.ManageChannels) ||
    settings.ticketClaimRoleIds.some((roleId) => member.roles.cache.has(roleId)) ||
    member.roles.cache.some((role) => staffRoleIds.includes(role.id));
  if (!canClaim) {
    await message.reply({ content: "رتبتك غير مخولة باستلام التكت.", allowedMentions: { repliedUser: false } });
    return true;
  }
  await message.channel.setTopic(`${message.channel.topic};ticket-claimed:${message.author.id}`);
  const ownerId = message.channel.topic.match(/ticket-owner:(\d+)/)?.[1];
  await message.channel.permissionOverwrites.edit(message.guild.id, { ViewChannel: false, SendMessages: false });
  if (ownerId) await message.channel.permissionOverwrites.edit(ownerId, { ViewChannel: true, SendMessages: true });
  await message.channel.permissionOverwrites.edit(message.author.id, { ViewChannel: true, SendMessages: true });
  for (const roleId of staffRoleIds) {
    await message.channel.permissionOverwrites.edit(roleId, { ViewChannel: true, SendMessages: false });
  }
  for (const roleId of [...new Set(settings.ticketAllowedAfterClaimRoleIds)]) {
    await message.channel.permissionOverwrites.edit(roleId, { ViewChannel: true, SendMessages: true });
  }
  if (settings.ticketClaimPoints > 0) await store.addPoints(message.guild.id, message.author.id, settings.ticketClaimPoints);
  await message.reply({
    content: `تم الاستلام من قبل ${message.author}\nتمت إضافة **${settings.ticketClaimPoints}** نقاط.`,
    allowedMentions: { repliedUser: false, users: [message.author.id] }
  });
  return true;
}

export async function handleTicketSelect(interaction: StringSelectMenuInteraction, store: Store) {
  if (!interaction.guild) return;
  if (interaction.customId === "ticket:admin-menu") {
    const action = interaction.values[0];
    if (action === "close") {
      await interaction.reply({ content: "الإغلاق من داخل التكت غير متاح؛ استخدم الاختصار المخصص للإغلاق من إعدادات البوت.", flags: MessageFlags.Ephemeral });
      return;
    }
    if (action === "owner-help") {
      const channel = interaction.channel;
      const settings = await store.getGuild(interaction.guild.id);
      const roleIds = settings.ticketOwnerRoleIds.length
        ? settings.ticketOwnerRoleIds
        : settings.ticketHelpRoleIds;
      const roleMentions = roleIds.map((roleId) => `<@&${roleId}>`).join(" ");
      const ownerMention = settings.ticketOwnerRoleIds.length ? "" : `<@${interaction.guild.ownerId}>`;
      await interaction.reply({
        content: `طلب مساعدة: ${ownerMention}${roleMentions ? ` ${roleMentions}` : ""}`,
        allowedMentions: { users: [interaction.guild.ownerId], roles: roleIds }
      });
      return;
    }
    await interaction.reply({
      content: "اختر العضو المراد إضافته:",
      components: [new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
        new UserSelectMenuBuilder()
          .setCustomId("ticket:admin-user")
          .setPlaceholder("اختر العضو")
          .setMinValues(1)
          .setMaxValues(1)
      )],
      flags: MessageFlags.Ephemeral
    });
    return;
  }
  if (!interaction.customId.startsWith("ticket:template-catalog:")) return;
  const templateId = interaction.customId.slice("ticket:template-catalog:".length);
  const channel = await openTicketFromTemplate(interaction.guild, interaction.user.id, templateId, interaction.values[0], store);
  await interaction.update({ content: `تم إنشاء التكت: ${channel}`, embeds: [], components: [] });
}

export async function handleTicketUserSelect(interaction: UserSelectMenuInteraction, store: Store) {
  if (!interaction.guild || interaction.customId !== "ticket:admin-user") return;
  const channel = interaction.channel;
  if (channel?.type !== ChannelType.GuildText || !channel.topic?.includes("ticket-owner:") || channel.topic.includes("ticket-closed:true")) {
    await interaction.reply({ content: "الإضافة متاحة داخل التكت فقط.", flags: MessageFlags.Ephemeral });
    return;
  }
  const settings = await store.getGuild(interaction.guild.id);
  const member = interaction.member as GuildMember;
  const staffRoleIds = ticketStaffRoles(channel, settings);
  const isStaff = member.permissions.has(PermissionFlagsBits.ManageChannels) ||
    member.roles.cache.some((role) => staffRoleIds.includes(role.id));
  if (!isStaff) {
    await interaction.reply({ content: "إضافة عضو للتكت مخصصة لفريق التكت والإدارة.", flags: MessageFlags.Ephemeral });
    return;
  }
  const userId = interaction.values[0];
  await channel.permissionOverwrites.edit(userId, {
    ViewChannel: true,
    SendMessages: true
  });
  await interaction.update({
    content: `تمت إضافة <@${userId}> إلى التكت.`,
    embeds: [],
    components: []
  });
}

function ticketControlRow(settings: GuildSettings) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("ticket:admin").setLabel("مساعدة إدارة").setStyle(ButtonStyle.Primary)
  );
}

function ticketStaffRoles(channel: TextChannel, settings: GuildSettings) {
  const marker = channel.topic?.split(";").find((part) => part.startsWith("ticket-staff:"));
  return marker ? marker.slice("ticket-staff:".length).split(",").filter(Boolean) : settings.ticketStaffRoleIds;
}

function sanitizeChannelName(value: string) {
  const name = value.trim().toLocaleLowerCase().replace(/\s+/g, "-").replace(/[^\p{L}\p{N}_-]/gu, "-").replace(/-+/g, "-").slice(0, 100);
  if (!name) throw new Error("اسم قناة التكت غير صالح.");
  return name;
}

export async function handleTicketButton(interaction: ButtonInteraction, store: Store) {
  const channel = interaction.channel;
  const guild = interaction.guild;
  if (interaction.customId.startsWith("ticket:open-template:")) {
    if (!guild) {
      await interaction.reply({ content: "يجب استخدام هذا الزر داخل السيرفر.", flags: MessageFlags.Ephemeral });
      return;
    }
    const settings = await store.getGuild(guild.id);
    const templateId = interaction.customId.slice("ticket:open-template:".length);
    const template = settings.ticketTemplates.find((item) => item.id === templateId);
    if (!template) throw new Error("قالب التكت غير موجود.");
    if (!settings.modules.tickets) throw new Error("نظام التكتات معطّل حاليًا.");
    const catalog = normalizedTicketCatalog(template);
    await interaction.reply({
      content: "اختر القسم المطلوب:",
      components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`ticket:template-catalog:${template.id}`)
          .setPlaceholder("اختر القسم")
          .addOptions(catalog.map(({ id, name }) => ({ label: name, value: id })))
        )],
        flags: MessageFlags.Ephemeral
    });
    return;
  }
  if (interaction.customId === "ticket:new" || interaction.customId === "ticket:edit") {
    await interaction.reply({ content: "هذه لوحة تكتات قديمة. أعد إعدادها من /setting ثم التكتات.", flags: MessageFlags.Ephemeral });
    return;
  }
  if (!guild || channel?.type !== ChannelType.GuildText || !channel.topic?.includes("ticket-owner:")) {
    await interaction.reply({ content: "هذا الزر ليس داخل تكت صالح.", flags: MessageFlags.Ephemeral });
    return;
  }
  const settings = await store.getGuild(guild.id);
  const member = interaction.member as GuildMember;
  const isStaff = member.permissions.has(PermissionFlagsBits.ManageChannels) ||
    member.roles.cache.some((role) => ticketStaffRoles(channel, settings).includes(role.id));
  const canUseHelp = settings.ticketHelpRoleIds.length
    ? member.roles.cache.some((role) => settings.ticketHelpRoleIds.includes(role.id))
    : isStaff;

  if (interaction.customId === "ticket:admin") {
    if (!canUseHelp) {
      await interaction.reply({ content: "أزرار الإدارة داخل التكت مخصصة لرتب القسم والإدارة فقط.", flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.reply({
      embeds: [systemEmbed("أدوات إدارة التكت", "اختر الإجراء الإداري المطلوب.")],
      components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId("ticket:admin-menu")
          .setPlaceholder("اختر إجراءً")
          .addOptions(
            { label: "إضافة شخص للتكت", value: "add-member" },
            { label: "مساعدة أونر", value: "owner-help" }
          )
      )],
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (interaction.customId === "ticket:claim") {
    if (!isStaff) {
      await interaction.reply({ content: "استلام التكت مخصص لفريق الدعم.", flags: MessageFlags.Ephemeral });
      return;
    }
    if (channel.topic.includes("ticket-claimed:")) {
      await interaction.reply({ content: "تم استلام هذا التكت مسبقًا.", flags: MessageFlags.Ephemeral });
      return;
    }
    await channel.setTopic(`${channel.topic};ticket-claimed:${interaction.user.id}`);
    const ownerId = channel.topic.match(/ticket-owner:(\d+)/)?.[1];
    const staffRoleIds = ticketStaffRoles(channel, settings);
    await channel.permissionOverwrites.edit(guild.id, { ViewChannel: false, SendMessages: false });
    if (ownerId) await channel.permissionOverwrites.edit(ownerId, { ViewChannel: true, SendMessages: true });
    await channel.permissionOverwrites.edit(interaction.user.id, { ViewChannel: true, SendMessages: true });
    for (const roleId of staffRoleIds) {
      await channel.permissionOverwrites.edit(roleId, { ViewChannel: true, SendMessages: false });
    }
    for (const roleId of [...new Set(settings.ticketAllowedAfterClaimRoleIds)]) {
      await channel.permissionOverwrites.edit(roleId, { ViewChannel: true, SendMessages: true });
    }
    if (settings.ticketClaimPoints > 0) {
      await store.addPoints(guild.id, interaction.user.id, settings.ticketClaimPoints);
    }
    await interaction.reply({
      embeds: [systemEmbed(
        "تم استلام التكت",
        `المستلم: ${interaction.user}\nالنقاط المضافة: **${settings.ticketClaimPoints}** نقطة\nاكتملت منح الكتابة للمستلم وصاحب التكت ورتب القسم المعنية.`
      )]
    });
    return;
  }

  if (interaction.customId === "ticket:reopen") {
    if (!isStaff) {
      await interaction.reply({ content: "إعادة فتح التكت مخصصة لفريق الدعم والإدارة.", flags: MessageFlags.Ephemeral });
      return;
    }
    if (!channel.topic?.includes("ticket-closed:true")) {
      await interaction.reply({ content: "التكت مفتوح بالفعل.", flags: MessageFlags.Ephemeral });
      return;
    }
    const ownerId = channel.topic.match(/ticket-owner:(\d+)/)?.[1];
    const staffRoleIds = ticketStaffRoles(channel, settings);
    await channel.permissionOverwrites.edit(guild.id, { ViewChannel: false, SendMessages: false });
    if (ownerId) await channel.permissionOverwrites.edit(ownerId, { ViewChannel: true, SendMessages: true });
    for (const roleId of staffRoleIds) {
      await channel.permissionOverwrites.edit(roleId, { ViewChannel: true, SendMessages: false });
    }
    for (const roleId of [...new Set(settings.ticketAllowedAfterClaimRoleIds)]) {
      await channel.permissionOverwrites.edit(roleId, { ViewChannel: true, SendMessages: true });
    }
    await channel.setTopic(channel.topic.split(";").filter((part) => !["ticket-closed:true"].includes(part) && !part.startsWith("ticket-claimed:")).join(";"));
    await channel.setName(channel.name.replace(/^closed-/, "").slice(0, 100));
    await interaction.update({
      content: "تم إعادة فتح التكت.",
      embeds: [],
      components: []
    });
    await channel.send({ content: `تمت إعادة فتح التكت بواسطة ${interaction.user}.`, components: [ticketControlRow(settings)] });
    return;
  }

  if (interaction.customId === "ticket:delete") {
    if (!isStaff) {
      await interaction.reply({ content: "حذف التكت مخصص لفريق الدعم والإدارة.", flags: MessageFlags.Ephemeral });
      return;
    }
    await channel.delete("تم حذف التكت من لوحة التحكم");
    await interaction.reply({ content: "تم حذف التكت.", flags: MessageFlags.Ephemeral });
    return;
  }

  if (interaction.customId === "ticket:close") {
    await interaction.reply({ content: "هذا الزر القديم للإغلاق غير نشط. استخدم الاختصار المخصص للإغلاق.", flags: MessageFlags.Ephemeral });
  }
}

export async function closeTicketChannel(
  guild: Guild,
  channel: TextChannel,
  closedBy: string,
  store: Store,
  client: import("discord.js").Client
) {
  const settings = await store.getGuild(guild.id);
  const topicSection = channel.topic?.split(";").find((part) => part.startsWith("ticket-section:"))?.slice("ticket-section:".length);
  const template = settings.ticketTemplates.find((item) => item.id === channel.topic?.match(/ticket-template:([^;]+)/)?.[1]);
  const section = template?.catalog.find((item) => item.id === topicSection);
  const ownerId = channel.topic?.match(/ticket-owner:(\d+)/)?.[1];
  const messages = await readTranscript(channel);
  const transcript = messages.reverse().map((message) => {
    const attachments = [...message.attachments.values()].map((item) => item.url).join(" ");
    return `[${message.createdAt.toISOString()}] ${message.author.tag}: ${message.content}${attachments ? `\nAttachments: ${attachments}` : ""}`;
  }).join("\n\n");
  const transcriptBuffer = Buffer.from(transcript || "No messages.", "utf8");
  if (transcriptBuffer.byteLength > 7_500_000) throw new Error("النسخة النصية تتجاوز حد الرفع.");
  const attachment = new AttachmentBuilder(transcriptBuffer, { name: `${channel.name}-transcript.txt` });
  const logChannelId = section?.logChannelId ?? settings.logChannelId;
  const logChannel = logChannelId ? await guild.channels.fetch(logChannelId) : null;
  if (logChannel?.isTextBased() && "send" in logChannel) {
    await logChannel.send({
      content: `نسخة محادثة التكت ${channel.name}`,
      files: [attachment],
      allowedMentions: { parse: [] }
    });
  } else if (ownerId) {
    const owner = await client.users.fetch(ownerId);
    await owner.send({
      content: `نسخة محادثة التكت ${channel.name}`,
      files: [attachment],
      allowedMentions: { parse: [] }
    });
  }
  if (channel.topic?.includes("ticket-closed:true")) return;
  await channel.permissionOverwrites.edit(guild.id, { ViewChannel: false, SendMessages: false });
  if (ownerId) await channel.permissionOverwrites.edit(ownerId, { ViewChannel: false, SendMessages: false });
  for (const roleId of [...new Set(settings.ticketAllowedAfterClaimRoleIds)]) {
    await channel.permissionOverwrites.edit(roleId, { SendMessages: false });
  }
  if (closedBy !== ownerId) {
    await channel.permissionOverwrites.edit(closedBy, { ViewChannel: false, SendMessages: false });
  }
  await channel.setTopic(`${channel.topic};ticket-closed:true`);
  await channel.setName(`closed-${channel.name}`.slice(0, 100));
  await channel.send({
    embeds: [systemEmbed("حذف أو فتح تكت", "اختر إعادة فتح التكت أو حذفه نهائيًا. يظهر هذا الإجراء لفريق الدعم والإدارة.")],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("ticket:reopen").setLabel("فتح التكت").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId("ticket:delete").setLabel("حذف التكت").setStyle(ButtonStyle.Danger)
    )]
  });
}

async function readTranscript(channel: TextBasedChannel & { messages: { fetch: (options: { limit: number; before?: string }) => Promise<import("discord.js").Collection<string, import("discord.js").Message>> } }) {
  const result: import("discord.js").Message[] = [];
  let before: string | undefined;
  while (true) {
    const page = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (page.size === 0) break;
    result.push(...page.values());
    before = page.last()?.id;
    if (page.size < 100) break;
  }
  return result;
}
