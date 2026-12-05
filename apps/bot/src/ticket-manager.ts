import { randomUUID } from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  MessageFlags,
  ModalBuilder,
  parseEmoji,
  PermissionFlagsBits,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ChannelSelectMenuInteraction,
  type Client,
  type Guild,
  type ModalSubmitInteraction,
  type RoleSelectMenuInteraction,
  type StringSelectMenuInteraction
} from "discord.js";
import { systemEmbed } from "./embed.js";
import { refreshTicketTemplatePanel, ticketTemplatePanel } from "./tickets.js";
import type { GuildSettings, Store, TicketTemplate } from "./store.js";

type TicketButtonStyle = TicketTemplate["buttonStyle"];

interface TicketSetupDraft {
  id: string;
  guildId: string;
  userId: string;
  panelChannelId: string;
  name: string;
  welcomeMessage: string;
  panelMessage: string;
  catalog: Array<{ id: string; name: string; staffRoleIds?: string[] }>;
  sectionRoleIds: Record<string, string[]>;
  buttonLabel: string;
  staffRoleIds?: string[];
  categoryId?: string;
  buttonStyle?: TicketButtonStyle;
}

interface TicketButtonEditDraft {
  id: string;
  guildId: string;
  userId: string;
  templateId: string;
  buttonLabel: string;
  buttonEmoji?: string;
}

const setupDrafts = new Map<string, TicketSetupDraft>();
const buttonEditDrafts = new Map<string, TicketButtonEditDraft>();

const buttonStyles: Array<{ label: string; value: TicketButtonStyle }> = [
  { label: "أزرق", value: "Primary" },
  { label: "رمادي", value: "Secondary" },
  { label: "أخضر", value: "Success" },
  { label: "أحمر", value: "Danger" }
];

export function ticketManagementPanel() {
  return {
    embeds: [systemEmbed("إدارة قوالب التكت", "أنشئ لوحة تكت جديدة أو عدّل لوحة موجودة. هذه القائمة مخصصة لمالك السيرفر والإدارة.")],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("ticket-template:admin:create").setLabel("إنشاء تكت").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId("ticket-template:admin:edit").setLabel("تعديل تكت موجود").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId("setting:home").setLabel("رجوع للإعدادات").setStyle(ButtonStyle.Secondary)
      )
    ]
  };
}

export async function handleTicketTemplateButton(interaction: ButtonInteraction, store: Store) {
  if (!interaction.guild) {
    await interaction.reply({ content: "استخدم إدارة التكتات داخل السيرفر.", flags: MessageFlags.Ephemeral });
    return;
  }
  const settings = await store.getGuild(interaction.guild.id);
  if (!canManageTickets(interaction, interaction.guild)) {
    await interaction.reply({ content: "إدارة قوالب التكت متاحة لمالك السيرفر أو لمن لديه صلاحية إدارة السيرفر.", flags: MessageFlags.Ephemeral });
    return;
  }
  if (interaction.customId.startsWith("ticket-template:delete-confirm:")) {
    const templateId = interaction.customId.slice("ticket-template:delete-confirm:".length);
    const template = findTemplate(settings.ticketTemplates, templateId);
    if (template.panelChannelId && template.panelMessageId) {
      try {
        const channel = await interaction.guild.channels.fetch(template.panelChannelId);
        if (channel?.isTextBased() && "messages" in channel) {
          const panel = await channel.messages.fetch(template.panelMessageId);
          await panel.delete();
        }
      } catch (error) {
        console.error(`Could not delete ticket panel ${template.id}:`, error);
      }
    }
    settings.ticketTemplates = settings.ticketTemplates.filter((item) => item.id !== templateId);
    await store.setGuild(settings);
    await interaction.update({
      embeds: [systemEmbed("تم حذف القالب", `حُذف القالب **${template.name}** ولوحة نشره.`)],
      components: []
    });
    return;
  }
  if (interaction.customId === "ticket-template:admin:publish-delete") {
    if (!settings.ticketTemplates.length) {
      await interaction.reply({ content: "لا توجد قوالب لتعديل نشرها أو حذفها.", flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.reply({
      content: "اختر القالب الذي تريد نشره أو حذف لوحة التكت الخاصة به:",
      components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId("ticket-template:choose-publish-delete")
          .setPlaceholder("اختر قالبًا")
          .addOptions(settings.ticketTemplates.slice(0, 25).map((template) => ({
            label: template.name.slice(0, 100),
            value: template.id
          })))
      )],
      flags: MessageFlags.Ephemeral
    });
    return;
  }
  if (interaction.customId === "ticket-template:admin:create") {
    if (settings.ticketTemplates.length >= 25) {
      await interaction.reply({ content: "وصلت إلى حد ٢٥ قالب تكت لأن قائمة Discord لا تعرض أكثر من ٢٥ خيارًا.", flags: MessageFlags.Ephemeral });
      return;
    }
    const modal = new ModalBuilder()
      .setCustomId(`ticket-template:create-basics:${interaction.channelId}`)
      .setTitle("إنشاء قالب تكت · الأسئلة ١ و٣ و٤ و٧");
    modal.addComponents(
      textInput("name", "١ اسم قالب التكت", "", TextInputStyle.Short, 80),
      textInput("welcome", "٣ الكلام داخل التكت", "اكتب تفاصيل طلبك هنا.", TextInputStyle.Paragraph, 1800),
      textInput("panel", "٤ الكلام خارج التكت", "اضغط الزر لفتح تكت جديد.", TextInputStyle.Paragraph, 1000),
      textInput("button", "٧ اسم زر فتح التكت", "إنشاء تكت", TextInputStyle.Short, 80)
    );
    await interaction.showModal(modal);
    return;
  }
  if (interaction.customId === "ticket-template:admin:edit") {
    if (!settings.ticketTemplates.length) {
      await interaction.reply({ content: "لا توجد قوالب تكت معدّة للتعديل. أنشئ قالبًا أولًا.", flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.reply({
      content: "اختر قالب التكت الذي تريد تعديله:",
      components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId("ticket-template:choose-edit")
          .setPlaceholder("اختر قالبًا")
          .addOptions(settings.ticketTemplates.slice(0, 25).map((template) => ({
            label: template.name.slice(0, 100),
            value: template.id,
            description: template.catalog.map((item) => item.name).join("، ").slice(0, 100) || "لا توجد أقسام"
          })))
      )],
      flags: MessageFlags.Ephemeral
    });
  }
}

export async function handleTicketTemplateSelect(interaction: StringSelectMenuInteraction, store: Store, client: Client) {
  if (!interaction.guild) return;
  const settings = await store.getGuild(interaction.guild.id);
  if (!canManageTickets(interaction, interaction.guild)) {
    await interaction.reply({ content: "إدارة قوالب التكت متاحة للإدارة فقط.", flags: MessageFlags.Ephemeral });
    return;
  }
  if (interaction.customId === "ticket-template:choose-publish-delete") {
    const template = findTemplate(settings.ticketTemplates, interaction.values[0]);
    await interaction.update({
      content: `اختر إجراءً للقالب **${template.name}**:`,
      components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`ticket-template:publish-delete-action:${template.id}`)
          .setPlaceholder("اختر النشر أو الحذف")
          .addOptions(
            { label: "نشر أو نقل اللوحة", value: "publish", description: "اختيار قناة جديدة لنشر لوحة التكت" },
            { label: "حذف القالب واللوحة", value: "delete", description: "حذف القالب نهائيًا وإزالة زر التكت" }
          )
      )]
    });
    return;
  }
  if (interaction.customId.startsWith("ticket-template:publish-delete-action:")) {
    const templateId = interaction.customId.slice("ticket-template:publish-delete-action:".length);
    const template = findTemplate(settings.ticketTemplates, templateId);
    const action = interaction.values[0];
    if (action === "publish") {
      await interaction.update({
        content: `اختر قناة نصية لنشر لوحة **${template.name}**:`,
        components: [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
          panelChannelSelect(`ticket-template:publish:${template.id}`)
        )]
      });
      return;
    }
    await interaction.update({
      content: `تأكيد حذف القالب **${template.name}**؟ لا يمكن التراجع بعد الحذف.`,
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`ticket-template:delete-confirm:${template.id}`).setLabel("تأكيد الحذف").setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId("setting:home").setLabel("إلغاء").setStyle(ButtonStyle.Secondary)
      )]
    });
    return;
  }
  if (interaction.customId === "ticket-template:choose-edit") {
    const template = findTemplate(settings.ticketTemplates, interaction.values[0]);
    await interaction.update({
      embeds: [systemEmbed(
        `إدارة التكت — ${template.name}`,
        `الأقسام: ${template.catalog.map((item) => item.name).join("، ") || "لا توجد أقسام"}\nاختر الخاصية التي تريد تعديلها، ثم عدّل التفعيل أو الاسم أو الرتب أو النشر مباشرة.`
      )],
      components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`ticket-template:edit-field:${template.id}`)
          .setPlaceholder("اختر ما تريد تعديله")
          .addOptions(
            { label: "اسم التكت ونصه", value: "name" },
            { label: "الأقسام ورتبها", value: "roles" },
            { label: "الكلام داخل التكت", value: "welcome" },
            { label: "الكلام خارج التكت", value: "panel" },
            { label: "الكاتيجوري ومكان القنوات", value: "catalog" },
            { label: "قناة نشر اللوحة", value: "location" },
            { label: "زر واسم الزر والإيموجي", value: "button" },
            { label: "استلام التكت ونقاطه وكلمته", value: "claim-config" },
            { label: "رتب الاستلام", value: "claim-roles" },
            { label: "رتب الكتابة بعد الاستلام", value: "after-claim" },
            { label: "رتب المساعدة للإدارة والأونر", value: "help-roles" },
            { label: "حذف هذا التكت والقالب", value: "delete" }
          )
      )]
    });
    return;
  }
  if (interaction.customId.startsWith("ticket-template:edit-field:") && interaction.values[0] === "delete") {
    const templateId = interaction.customId.slice("ticket-template:edit-field:".length);
    const template = findTemplate(settings.ticketTemplates, templateId);
    await interaction.update({
      content: `تأكيد حذف التكت والقالب **${template.name}**؟ لن تظهر اللوحة بعد الحذف.`,
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`ticket-template:delete-confirm:${template.id}`).setLabel("حذف نهائي").setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId("setting:ticket-templates").setLabel("إلغاء والرجوع").setStyle(ButtonStyle.Secondary)
      )]
    });
    return;
  }
  if (interaction.customId.startsWith("ticket-template:edit-section:")) {
    const templateId = interaction.customId.slice("ticket-template:edit-section:".length);
    const template = findTemplate(settings.ticketTemplates, templateId);
    const section = interaction.values[0];
    const item = template.catalog.find((entry) => entry.id === section);
    await interaction.update({
      content: `تعديل قسم **${item?.name ?? section}**:`,
      components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`ticket-template:edit-section-field:${template.id}:${section}`)
          .setPlaceholder("اختر إعداد القسم")
          .addOptions(
            { label: "اسم القسم", value: "name" },
            { label: "رتب المنشن", value: "roles" },
            { label: "الكتالوج", value: "category" },
            { label: "قناة اللوق", value: "log" },
            { label: "عنوان الإيمبد", value: "embed-title" },
            { label: "نص الإيمبد", value: "embed-description" },
            { label: "لون الإيمبد", value: "embed-color" },
            { label: "صورة القسم", value: "image" }
          )
      )]
    });
    return;
  }
  if (interaction.customId.startsWith("ticket-template:edit-section-field:")) {
    const [, , templateId, section] = interaction.customId.split(":");
    const template = findTemplate(settings.ticketTemplates, templateId);
    const item = template.catalog.find((entry) => entry.id === section);
    const field = interaction.values[0];
    if (field === "roles") {
      await interaction.update({
        content: "اختر رتب المنشن لهذا القسم:",
        components: [new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
          new RoleSelectMenuBuilder()
            .setCustomId(`ticket-template:edit-section-roles:${template.id}:${section}`)
            .setMinValues(0)
            .setMaxValues(25)
        )]
      });
      return;
    }
    if (field === "category") {
      await interaction.update({
        content: "اختر كاتيجوري قنوات هذا القسم:",
        components: [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
          new ChannelSelectMenuBuilder()
            .setCustomId(`ticket-template:edit-section-category:${template.id}:${section}`)
            .setChannelTypes(ChannelType.GuildCategory)
            .setMinValues(1)
            .setMaxValues(1)
        )]
      });
      return;
    }
    if (field === "log") {
      await interaction.update({
        content: "اختر قناة اللوق لهذا القسم:",
        components: [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
          panelChannelSelect(`ticket-template:edit-section-log:${template.id}:${section}`)
        )]
      });
      return;
    }
    const modal = new ModalBuilder()
      .setCustomId(`ticket-template:edit-section-modal:${template.id}:${section}:${field}`)
      .setTitle("تعديل إعداد قسم التكت");
    const labels: Record<string, string> = {
      name: "اسم القسم",
      "embed-title": "عنوان الإيمبد",
      "embed-description": "نص الإيمبد",
      "embed-color": "لون الإيمبد بصيغة #RRGGBB",
      image: "رابط صورة القسم"
    };
    const currentValues: Record<string, string> = {
      name: item?.name ?? section,
      "embed-title": item?.embedTitle ?? "",
      "embed-description": item?.embedDescription ?? "",
      "embed-color": item?.embedColor ?? "#5865F2",
      image: item?.imageUrl ?? ""
    };
    modal.addComponents(textInput(field, labels[field], currentValues[field] ?? "", field === "embed-description" ? TextInputStyle.Paragraph : TextInputStyle.Short, 1000, false));
    await interaction.showModal(modal);
    return;
  }
  if (!interaction.customId.startsWith("ticket-template:edit-field:")) return;
  const templateId = interaction.customId.slice("ticket-template:edit-field:".length);
  const template = findTemplate(settings.ticketTemplates, templateId);
  const field = interaction.values[0];
  if (field === "roles") {
    await interaction.update({
      content: "اختر القسم الذي تريد تعديل رتب أعضائه:",
      components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`ticket-template:edit-section:${template.id}`)
          .setPlaceholder("اختر القسم")
          .addOptions(template.catalog.slice(0, 25).map((item) => ({
            label: item.name.slice(0, 100),
            value: item.id,
            description: item.staffRoleIds?.length ? `${item.staffRoleIds.length} رتبة محددة` : "لا توجد رتب محددة"
          })))
      )]
    });
    return;
  }
  if (field === "claim-config") {
    const modal = new ModalBuilder()
      .setCustomId("ticket-template:edit-claim-config")
      .setTitle("إعدادات الاستلام والكتابة");
    modal.addComponents(
      textInput("keyword", "كلمة الاستلام", settings.ticketClaimKeyword, TextInputStyle.Short, 32),
      textInput("points", "نقاط الاستلام", String(settings.ticketClaimPoints), TextInputStyle.Short, 3)
    );
    await interaction.showModal(modal);
    return;
  }
  if (field === "claim-roles") {
    await interaction.update({
      content: "اختر رتب الأعضاء المسموح لهم باستلام التكت:",
      components: [new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
        new RoleSelectMenuBuilder().setCustomId("ticket-template:edit-claim-roles").setMinValues(0).setMaxValues(25)
      )]
    });
    return;
  }
  if (field === "after-claim") {
    await interaction.update({
      content: "اختر رتبًا إضافية يسمح لها بالكتابة بعد الاستلام:",
      components: [new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
        new RoleSelectMenuBuilder().setCustomId("ticket-template:edit-after-claim-roles").setMinValues(0).setMaxValues(25)
      )]
    });
    return;
  }
  if (field === "help-roles") {
    await interaction.update({
      content: "اختر رتب مساعدة الإدارة والأونر:",
      components: [new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
        new RoleSelectMenuBuilder().setCustomId("ticket-template:edit-help-roles").setMinValues(0).setMaxValues(25)
      )]
    });
    return;
  }
  if (field === "location") {
    await interaction.update({
      content: "اختر القناة النصية التي تريد نشر لوحة التكت فيها:",
      components: [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
        panelChannelSelect(`ticket-template:edit-location:${template.id}`)
      )]
    });
    return;
  }
  if (field === "catalog") {
    await interaction.update({
      content: "اختر تصنيفًا من قنوات السيرفر ليكون كتالوج هذا القالب ومكان إنشاء قنوات التكت:",
      components: [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
        categorySelect(`ticket-template:edit-catalog:${template.id}`)
      )]
    });
    return;
  }
  if (field === "button") {
    const draftId = randomUUID();
    buttonEditDrafts.set(draftId, {
      id: draftId,
      guildId: interaction.guild.id,
      userId: interaction.user.id,
      templateId: template.id,
      buttonLabel: template.buttonLabel,
      buttonEmoji: template.buttonEmoji
    });
    const modal = new ModalBuilder()
      .setCustomId(`ticket-template:edit-button:${draftId}`)
      .setTitle("إعداد زر فتح التكت");
    modal.addComponents(
      textInput("label", "اسم الزر", template.buttonLabel, TextInputStyle.Short, 80),
      textInput("emoji", "الإيموجي (اختياري)", template.buttonEmoji ?? "", TextInputStyle.Short, 100, false)
    );
    await interaction.showModal(modal);
    return;
  }
  const modal = new ModalBuilder()
    .setCustomId(`ticket-template:edit:${field}:${template.id}`)
    .setTitle("تعديل قالب التكت");
  if (field === "name") {
    modal.addComponents(textInput("value", "اسم التكت", template.name, TextInputStyle.Short, 80));
  } else if (field === "welcome") {
    modal.addComponents(textInput("value", "الكلام داخل التكت", template.welcomeMessage, TextInputStyle.Paragraph, 1800));
  } else if (field === "panel") {
    modal.addComponents(textInput("value", "الكلام خارج التكت", template.panelMessage, TextInputStyle.Paragraph, 1000));
  } else {
    throw new Error("خيار تعديل التكت غير صالح.");
  }
  await interaction.showModal(modal);
}

export async function handleTicketTemplateRoleSelect(interaction: RoleSelectMenuInteraction, store: Store, client: Client) {
  if (!interaction.guild || !interaction.customId.startsWith("ticket-template:")) return;
  if (!canManageTickets(interaction, interaction.guild)) {
    await interaction.reply({ content: "إدارة قوالب التكت متاحة للإدارة فقط.", flags: MessageFlags.Ephemeral });
    return;
  }
  const settings = await store.getGuild(interaction.guild.id);
  if (interaction.customId === "ticket-template:edit-claim-roles") {
    settings.ticketClaimRoleIds = validateStaffRoleIds(interaction.values, interaction.guild.id);
    await store.setGuild(settings);
    await interaction.update({ content: "تم حفظ رتب الاستلام للتكتات.", components: [] });
    return;
  }
  if (interaction.customId === "ticket-template:edit-after-claim-roles") {
    settings.ticketAllowedAfterClaimRoleIds = validateStaffRoleIds(interaction.values, interaction.guild.id);
    await store.setGuild(settings);
    await interaction.update({ content: "تم حفظ رتب الكتابة بعد الاستلام.", components: [] });
    return;
  }
  if (interaction.customId === "ticket-template:edit-help-roles") {
    settings.ticketHelpRoleIds = validateStaffRoleIds(interaction.values, interaction.guild.id);
    settings.ticketOwnerRoleIds = validateStaffRoleIds(interaction.values, interaction.guild.id);
    await store.setGuild(settings);
    await interaction.update({ content: "تم حفظ رتب مساعدة الإدارة والأونر.", components: [] });
    return;
  }
  if (interaction.customId.startsWith("ticket-template:edit-section-roles:")) {
    const [, , templateId, section] = interaction.customId.split(":");
    const template = findTemplate(settings.ticketTemplates, templateId);
    const roleIds = validateStaffRoleIds(interaction.values, interaction.guild.id);
    const item = template.catalog.find((entry) => entry.id === section);
    if (item) item.staffRoleIds = roleIds;
    else template.catalog.push({ id: section, name: section, staffRoleIds: roleIds });
    template.staffRoleIds = [...new Set(template.catalog.flatMap((entry) => entry.staffRoleIds ?? []))];
    const refreshNote = await saveTemplate(settings, template, store, client);
    await interaction.update({
      content: `تم حفظ رتب المنشن لقسم التكت.${refreshNote}`,
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("ticket-template:admin:edit").setLabel("العودة لتعديل التكتات").setStyle(ButtonStyle.Primary)
      )]
    });
    return;
  }
  if (interaction.customId.startsWith("ticket-template:setup-roles:")) {
    const draftId = interaction.customId.slice("ticket-template:setup-roles:".length);
    const draft = findSetupDraft(draftId, interaction.guild.id, interaction.user.id);
    draft.sectionRoleIds.support = validateStaffRoleIds(interaction.values, interaction.guild.id);
    draft.staffRoleIds = draft.sectionRoleIds.support;
    await interaction.update({
      content: "رتب قسم الشكوى — اختر الرتب التي تُمنشن وتستلم الشكاوى:",
      components: [new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
        new RoleSelectMenuBuilder()
          .setCustomId(`ticket-template:setup-section-roles:complaint:${draft.id}`)
          .setMinValues(0)
          .setMaxValues(25)
      )]
    });
    return;
  }
  if (interaction.customId.startsWith("ticket-template:setup-section-roles:")) {
    const [, , section, draftId] = interaction.customId.split(":");
    const draft = findSetupDraft(draftId, interaction.guild.id, interaction.user.id);
    draft.sectionRoleIds[section] = validateStaffRoleIds(interaction.values, interaction.guild.id);
    if (section === "complaint") {
      await interaction.update({
        content: "رتب قسم شراء الرتب — اختر الرتب التي تُمنشن وتستلم طلبات الشراء:",
        components: [new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
          new RoleSelectMenuBuilder()
            .setCustomId(`ticket-template:setup-section-roles:purchase:${draft.id}`)
            .setMinValues(0)
            .setMaxValues(25)
        )]
      });
      return;
    }
    await interaction.update({
      content: "السؤال ٥ من ٧: اختر تصنيفًا للكتالوج ومكان إنشاء التكتات:",
      components: [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
        categorySelect(`ticket-template:setup-catalog:${draft.id}`)
      )]
    });
    return;
  }
  if (!interaction.customId.startsWith("ticket-template:edit-roles:")) return;
  const template = findTemplate(settings.ticketTemplates, interaction.customId.slice("ticket-template:edit-roles:".length));
  template.staffRoleIds = validateStaffRoleIds(interaction.values, interaction.guild.id);
  const refreshNote = await saveTemplate(settings, template, store, client);
  await interaction.update({ content: `تم تحديث رتب قالب **${template.name}**.${refreshNote}`, components: [] });
}

export async function handleTicketTemplateChannelSelect(interaction: ChannelSelectMenuInteraction, store: Store, client: Client) {
  if (!interaction.guild || !interaction.customId.startsWith("ticket-template:")) return;
  if (!canManageTickets(interaction, interaction.guild)) {
    await interaction.reply({ content: "إدارة قوالب التكت متاحة للإدارة فقط.", flags: MessageFlags.Ephemeral });
    return;
  }
  if (interaction.customId.startsWith("ticket-template:edit-section-category:")) {
    const [, , templateId, section] = interaction.customId.split(":");
    const settings = await store.getGuild(interaction.guild.id);
    const template = findTemplate(settings.ticketTemplates, templateId);
    const item = template.catalog.find((entry) => entry.id === section);
    if (!item) throw new Error("القسم غير موجود.");
    item.categoryId = interaction.values[0];
    await saveTemplate(settings, template, store, client);
    await interaction.update({ content: "تم حفظ كاتيجوري القسم.", components: [] });
    return;
  }
  if (interaction.customId.startsWith("ticket-template:edit-section-log:")) {
    const [, , templateId, section] = interaction.customId.split(":");
    const settings = await store.getGuild(interaction.guild.id);
    const template = findTemplate(settings.ticketTemplates, templateId);
    const item = template.catalog.find((entry) => entry.id === section);
    if (!item) throw new Error("القسم غير موجود.");
    item.logChannelId = interaction.values[0];
    await saveTemplate(settings, template, store, client);
    await interaction.update({ content: "تم حفظ قناة اللوق للقسم.", components: [] });
    return;
  }
  if (interaction.customId.startsWith("ticket-template:publish:")) {
    const templateId = interaction.customId.slice("ticket-template:publish:".length);
    const settings = await store.getGuild(interaction.guild.id);
    const template = findTemplate(settings.ticketTemplates, templateId);
    const channel = await interaction.guild.channels.fetch(interaction.values[0]);
    if (channel?.type !== ChannelType.GuildText) throw new Error("يجب اختيار قناة نصية لنشر لوحة التكت.");
    if (template.panelChannelId && template.panelMessageId) {
      try {
        const previousChannel = await client.channels.fetch(template.panelChannelId);
        if (previousChannel?.isTextBased() && "messages" in previousChannel) {
          const previousPanel = await previousChannel.messages.fetch(template.panelMessageId);
          await previousPanel.delete();
        }
      } catch (error) {
        console.error(`Could not remove previous ticket panel ${template.id}:`, error);
      }
    }
    const panel = await channel.send(ticketTemplatePanel(template));
    template.panelChannelId = channel.id;
    template.panelMessageId = panel.id;
    await store.setGuild(settings);
    await interaction.update({
      content: `تم نشر لوحة القالب **${template.name}** في ${channel}.`,
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId("ticket-template:admin:publish-delete").setLabel("إدارة قالب آخر").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("setting:home").setLabel("رجوع للإعدادات").setStyle(ButtonStyle.Primary)
      )]
    });
    return;
  }
  if (interaction.customId.startsWith("ticket-template:setup-catalog:")) {
    const draftId = interaction.customId.slice("ticket-template:setup-catalog:".length);
    const draft = findSetupDraft(draftId, interaction.guild.id, interaction.user.id);
    const category = await interaction.guild.channels.fetch(interaction.values[0]);
    if (category?.type !== ChannelType.GuildCategory) throw new Error("يجب اختيار تصنيف من قنوات السيرفر.");
    draft.categoryId = category.id;
    draft.catalog = [
      { id: "support", name: "دعم فني", staffRoleIds: draft.sectionRoleIds.support },
      { id: "complaint", name: "شكوى", staffRoleIds: draft.sectionRoleIds.complaint },
      { id: "purchase", name: "شراء رتب", staffRoleIds: draft.sectionRoleIds.purchase }
    ];
    await interaction.update({
      content: "السؤال ٦ من ٧: اختر القناة النصية التي ستُنشر فيها لوحة التكت:",
      components: [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
        panelChannelSelect(`ticket-template:setup-location:${draft.id}`)
      )]
    });
    return;
  }
  if (interaction.customId.startsWith("ticket-template:setup-location:")) {
    const draftId = interaction.customId.slice("ticket-template:setup-location:".length);
    const draft = findSetupDraft(draftId, interaction.guild.id, interaction.user.id);
    const channel = await interaction.guild.channels.fetch(interaction.values[0]);
    if (channel?.type !== ChannelType.GuildText) throw new Error("يجب اختيار قناة نصية لنشر لوحة التكت.");
    draft.panelChannelId = channel.id;
    await interaction.update({
      content: "السؤال ٧ من ٧: اختر لون زر فتح التكت:",
      components: [buttonStyleSelector(`ticket-template:button-style:create:${draft.id}`)]
    });
    return;
  }
  if (interaction.customId.startsWith("ticket-template:edit-catalog:")) {
    const settings = await store.getGuild(interaction.guild.id);
    const template = findTemplate(settings.ticketTemplates, interaction.customId.slice("ticket-template:edit-catalog:".length));
    const category = await interaction.guild.channels.fetch(interaction.values[0]);
    if (category?.type !== ChannelType.GuildCategory) throw new Error("يجب اختيار تصنيف من قنوات السيرفر.");
    template.categoryId = category.id;
    template.catalog = [
      { id: "support", name: "دعم فني", staffRoleIds: template.catalog.find((entry) => entry.id === "support")?.staffRoleIds ?? [] },
      { id: "complaint", name: "شكوى", staffRoleIds: template.catalog.find((entry) => entry.id === "complaint")?.staffRoleIds ?? [] },
      { id: "purchase", name: "شراء رتب", staffRoleIds: template.catalog.find((entry) => entry.id === "purchase")?.staffRoleIds ?? [] }
    ];
    const refreshNote = await saveTemplate(settings, template, store, client);
    await interaction.update({ content: `تم تحديث كتالوج ومكان إنشاء تكتات **${template.name}**.${refreshNote}`, components: [] });
    return;
  }
  if (!interaction.customId.startsWith("ticket-template:edit-location:")) return;
  const settings = await store.getGuild(interaction.guild.id);
  const template = findTemplate(settings.ticketTemplates, interaction.customId.slice("ticket-template:edit-location:".length));
  const channel = await interaction.guild.channels.fetch(interaction.values[0]);
  if (channel?.type !== ChannelType.GuildText) throw new Error("يجب اختيار قناة نصية لنشر لوحة التكت.");
  const previousChannelId = template.panelChannelId;
  const previousMessageId = template.panelMessageId;
  if (previousChannelId === channel.id) {
    const refreshNote = await saveTemplate(settings, template, store, client);
    await interaction.update({ content: `تم حفظ قناة لوحة **${template.name}**.${refreshNote}`, components: [] });
    return;
  }
  const panel = await channel.send(ticketTemplatePanel(template));
  template.panelChannelId = channel.id;
  template.panelMessageId = panel.id;
  try {
    await saveTemplate(settings, template, store, client);
  } catch (error) {
    await panel.delete().catch((deleteError: unknown) => console.error("Could not remove unpublished ticket panel:", deleteError));
    throw error;
  }
  if (previousChannelId && previousMessageId) {
    try {
      const previousChannel = await client.channels.fetch(previousChannelId);
      if (previousChannel?.type === ChannelType.GuildText) {
        const previousPanel = await previousChannel.messages.fetch(previousMessageId);
        await previousPanel.edit({ components: [] });
      }
    } catch (error) {
      console.error(`Moved ticket panel ${template.id} but could not disable its previous message:`, error);
    }
  }
  await interaction.update({ content: `تم نقل لوحة **${template.name}** إلى ${channel}.`, components: [] });
}

export async function handleTicketTemplateModal(interaction: ModalSubmitInteraction, store: Store, client: Client) {
  if (!interaction.guild || !interaction.customId.startsWith("ticket-template:")) return;
  if (!canManageTickets(interaction, interaction.guild)) {
    await interaction.reply({ content: "إدارة قوالب التكت متاحة للإدارة فقط.", flags: MessageFlags.Ephemeral });
    return;
  }
  const parts = interaction.customId.split(":");
  if (interaction.customId === "ticket-template:edit-claim-config") {
    const settings = await store.getGuild(interaction.guild.id);
    const keyword = requiredText(interaction.fields.getTextInputValue("keyword"), 32, "كلمة الاستلام");
    const points = Number(interaction.fields.getTextInputValue("points"));
    if (!Number.isInteger(points) || points < 0 || points > 100) throw new Error("نقاط الاستلام يجب أن تكون من 0 إلى 100.");
    settings.ticketClaimKeyword = keyword;
    settings.ticketClaimPoints = points;
    await store.setGuild(settings);
    await interaction.reply({ content: `تم حفظ استلام التكت: كلمة **${keyword}** ونقاط **${points}**.`, flags: MessageFlags.Ephemeral });
    return;
  }
  if (parts[1] === "edit-section-modal") {
    const [, , templateId, section, field] = parts;
    const settings = await store.getGuild(interaction.guild.id);
    const template = findTemplate(settings.ticketTemplates, templateId);
    let item = template.catalog.find((entry) => entry.id === section);
    if (!item) {
      item = { id: section, name: section };
      template.catalog.push(item);
    }
    const value = interaction.fields.getTextInputValue(field).trim();
    if (field === "name") item.name = value || item.name;
    else if (field === "embed-title") item.embedTitle = value;
    else if (field === "embed-description") item.embedDescription = value;
    else if (field === "embed-color") {
      if (value && !/^#[\da-f]{6}$/i.test(value)) throw new Error("اللون يجب أن يكون بصيغة #RRGGBB.");
      item.embedColor = value;
    } else if (field === "image") item.imageUrl = value;
    const refreshNote = await saveTemplate(settings, template, store, client);
    await interaction.reply({ content: `تم حفظ إعدادات قسم **${item.name}**.${refreshNote}`, flags: MessageFlags.Ephemeral });
    return;
  }
  if (parts[1] === "create-basics") {
    const name = requiredText(interaction.fields.getTextInputValue("name"), 80, "اسم التكت");
    const welcomeMessage = requiredText(interaction.fields.getTextInputValue("welcome"), 1800, "الكلام داخل التكت");
    const panelMessage = requiredText(interaction.fields.getTextInputValue("panel"), 1000, "الكلام خارج التكت");
    const buttonLabel = requiredText(interaction.fields.getTextInputValue("button"), 80, "اسم الزر");
    const draftId = randomUUID();
    setupDrafts.set(draftId, {
      id: draftId,
      guildId: interaction.guild.id,
      userId: interaction.user.id,
      panelChannelId: parts[2],
      name,
      welcomeMessage,
      panelMessage,
      catalog: [],
      sectionRoleIds: {},
      buttonLabel
    });
    await interaction.reply({
      content: "السؤال ٢ من ٧: رتب قسم الدعم الفني:",
      components: [new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
        new RoleSelectMenuBuilder()
          .setCustomId(`ticket-template:setup-roles:${draftId}`)
          .setMinValues(0)
          .setMaxValues(25)
      )],
      flags: MessageFlags.Ephemeral
    });
    return;
  }
  if (parts[1] === "setup-emoji") {
    const draft = findSetupDraft(parts[2], interaction.guild.id, interaction.user.id);
    const emoji = optionalEmoji(interaction.fields.getTextInputValue("emoji"));
    const template: TicketTemplate = {
      id: randomUUID(),
      name: draft.name,
      staffRoleIds: draft.staffRoleIds ?? [],
      welcomeMessage: draft.welcomeMessage,
      panelMessage: draft.panelMessage,
      catalog: draft.catalog,
      categoryId: draft.categoryId,
      buttonLabel: draft.buttonLabel,
      buttonStyle: draft.buttonStyle ?? "Primary",
      buttonEmoji: emoji
    };
    const channel = await client.channels.fetch(draft.panelChannelId);
    if (channel?.type !== ChannelType.GuildText) throw new Error("قناة نشر لوحة التكت لم تعد متاحة.");
    const panel = await channel.send(ticketTemplatePanel(template));
    template.panelChannelId = channel.id;
    template.panelMessageId = panel.id;
    const settings = await store.getGuild(interaction.guild.id);
    if (settings.ticketTemplates.length >= 25) {
      await panel.delete().catch((error: unknown) => console.error("Could not remove ticket panel after template limit was reached:", error));
      throw new Error("وصلت إلى حد ٢٥ قالب تكت أثناء إعداد هذا القالب.");
    }
    settings.ticketTemplates.push(template);
    try {
      await store.setGuild(settings);
    } catch (error) {
      await panel.delete().catch((deleteError: unknown) => console.error("Could not remove unsaved ticket panel:", deleteError));
      throw error;
    }
    setupDrafts.delete(draft.id);
    await interaction.reply({ content: `اكتمل إعداد **${template.name}** ونُشرت لوحته في ${channel}.`, flags: MessageFlags.Ephemeral });
    return;
  }
  if (parts[1] === "edit") {
    const field = parts[2];
    const template = findTemplate((await store.getGuild(interaction.guild.id)).ticketTemplates, parts[3]);
    const maximum = field === "welcome" ? 1800 : field === "panel" ? 1000 : 80;
    const value = requiredText(interaction.fields.getTextInputValue("value"), maximum, "القيمة");
    if (field === "name") template.name = value;
    else if (field === "welcome") template.welcomeMessage = value;
    else if (field === "panel") template.panelMessage = value;
    else throw new Error("خيار تعديل التكت غير صالح.");
    const settings = await store.getGuild(interaction.guild.id);
    const refreshNote = await saveTemplate(settings, template, store, client);
    await interaction.reply({ content: `تم حفظ تعديل **${template.name}**.${refreshNote}`, flags: MessageFlags.Ephemeral });
    return;
  }
  if (parts[1] === "edit-button") {
    const draft = buttonEditDrafts.get(parts[2]);
    if (!draft || draft.guildId !== interaction.guild.id || draft.userId !== interaction.user.id) {
      throw new Error("انتهت صلاحية إعداد الزر؛ ابدأ التعديل من جديد.");
    }
    draft.buttonLabel = requiredText(interaction.fields.getTextInputValue("label"), 80, "اسم الزر");
    draft.buttonEmoji = optionalEmoji(interaction.fields.getTextInputValue("emoji"));
    await interaction.reply({
      content: "السؤال ٧ من ٧: اختر لون زر فتح التكت:",
      components: [buttonStyleSelector(`ticket-template:button-style:edit:${draft.id}`)],
      flags: MessageFlags.Ephemeral
    });
  }
}

export async function handleTicketTemplateStyleSelect(interaction: StringSelectMenuInteraction, store: Store, client: Client) {
  if (!interaction.guild) return;
  if (!canManageTickets(interaction, interaction.guild)) {
    await interaction.reply({ content: "إدارة قوالب التكت متاحة للإدارة فقط.", flags: MessageFlags.Ephemeral });
    return;
  }
  const [prefix, mode, action, id] = interaction.customId.split(":");
  if (prefix !== "ticket-template" || mode !== "button-style") return;
  const style = interaction.values[0] as TicketButtonStyle;
  if (!buttonStyles.some((option) => option.value === style)) throw new Error("لون الزر غير صالح.");
  if (action === "create") {
    const draft = findSetupDraft(id, interaction.guild.id, interaction.user.id);
    draft.buttonStyle = style;
    const modal = new ModalBuilder().setCustomId(`ticket-template:setup-emoji:${draft.id}`).setTitle("السؤال ٧: إيموجي زر التكت");
    modal.addComponents(textInput("emoji", "الإيموجي (اختياري)", "", TextInputStyle.Short, 100, false));
    await interaction.showModal(modal);
    return;
  }
  if (action === "edit") {
    const draft = buttonEditDrafts.get(id);
    if (!draft || draft.guildId !== interaction.guild.id || draft.userId !== interaction.user.id) {
      throw new Error("انتهت صلاحية إعداد الزر؛ ابدأ التعديل من جديد.");
    }
    const settings = await store.getGuild(interaction.guild.id);
    const template = findTemplate(settings.ticketTemplates, draft.templateId);
    template.buttonLabel = draft.buttonLabel;
    template.buttonEmoji = draft.buttonEmoji;
    template.buttonStyle = style;
    const refreshNote = await saveTemplate(settings, template, store, client);
    buttonEditDrafts.delete(id);
    await interaction.update({ content: `تم تحديث زر **${template.name}**.${refreshNote}`, components: [] });
  }
}

function buttonStyleSelector(customId: string) {
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(customId)
      .setPlaceholder("اختر لون الزر")
      .addOptions(buttonStyles.map(({ label, value }) => ({ label, value })))
  );
}

function categorySelect(customId: string) {
  return new ChannelSelectMenuBuilder()
    .setCustomId(customId)
    .setChannelTypes(ChannelType.GuildCategory)
    .setMinValues(1)
    .setMaxValues(1);
}

function panelChannelSelect(customId: string) {
  return new ChannelSelectMenuBuilder()
    .setCustomId(customId)
    .setChannelTypes(ChannelType.GuildText)
    .setMinValues(1)
    .setMaxValues(1);
}

function textInput(
  id: string,
  label: string,
  value: string,
  style: TextInputStyle,
  maxLength: number,
  required = true
) {
  return new ActionRowBuilder<TextInputBuilder>().addComponents(
    new TextInputBuilder()
      .setCustomId(id)
      .setLabel(label)
      .setStyle(style)
      .setValue(value.slice(0, maxLength))
      .setMaxLength(maxLength)
      .setRequired(required)
  );
}

export function parseTicketCatalog(value: string) {
  const items = value.split("\n").map((line) => {
    const [id, ...label] = line.split(":");
    return { id: id.trim(), name: label.join(":").trim() };
  });
  if (
    items.length < 1 ||
    items.length > 25 ||
    items.some((item) => !/^[a-z0-9_-]{1,30}$/i.test(item.id) || !item.name || item.name.length > 80) ||
    new Set(items.map((item) => item.id)).size !== items.length
  ) {
    throw new Error("اكتب من قسم إلى ٢٥ قسمًا، كل سطر بصيغة id:الاسم وبمعرّفات فريدة.");
  }
  return items;
}

function optionalEmoji(value: string) {
  const emoji = value.trim();
  if (!emoji) return undefined;
  if (emoji.length > 100 || !parseEmoji(emoji)) throw new Error("الإيموجي غير صالح.");
  return emoji;
}

function validateStaffRoleIds(roleIds: string[], everyoneRoleId: string) {
  if (roleIds.includes(everyoneRoleId)) throw new Error("لا يمكن استخدام رتبة @everyone كرتبة دعم أو منشن.");
  return roleIds;
}

function requiredText(value: string, maximum: number, label: string) {
  const text = value.trim();
  if (!text || text.length > maximum) throw new Error(`${label} مطلوب وبحد أقصى ${maximum} حرفًا.`);
  return text;
}

function findTemplate(templates: TicketTemplate[], id: string) {
  const template = templates.find((item) => item.id === id);
  if (!template) throw new Error("قالب التكت غير موجود.");
  return template;
}

function findSetupDraft(id: string, guildId: string, userId: string) {
  const draft = setupDrafts.get(id);
  if (!draft || draft.guildId !== guildId || draft.userId !== userId) {
    throw new Error("انتهت صلاحية إعداد التكت؛ ابدأ من جديد.");
  }
  return draft;
}

async function saveTemplate(settings: GuildSettings, template: TicketTemplate, store: Store, client: Client) {
  const index = settings.ticketTemplates.findIndex((item) => item.id === template.id);
  if (index < 0) throw new Error("قالب التكت غير موجود.");
  settings.ticketTemplates[index] = template;
  await store.setGuild(settings);
  try {
    await refreshTicketTemplatePanel(client, template);
    return "";
  } catch (error) {
    console.error(`Saved ticket template ${template.id} but could not refresh its public panel:`, error);
    return " تم حفظ الإعدادات لكن تعذر تحديث لوحة التكت القديمة؛ أعد نشر اللوحة.";
  }
}

function canManageTickets(interaction: { user: { id: string }; memberPermissions: import("discord.js").PermissionsBitField | null }, guild: Guild) {
  return interaction.user.id === guild.ownerId || !!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
}
