import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  EmbedBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuInteraction,
  type TextChannel,
  type User
} from "discord.js";
import { askGemini } from "./ai.js";

interface RoulettePlayer {
  id: string;
  name: string;
  alive: boolean;
}

interface RouletteGame {
  ownerId: string;
  round: number;
  phase: "lobby" | "active" | "spinning";
  players: Map<string, RoulettePlayer>;
  messageId: string;
  timer?: NodeJS.Timeout;
}

type MafiaRole = "mafia" | "doctor" | "detective" | "mayor" | "spy" | "sniper" | "villager";
interface MafiaPlayer {
  id: string;
  name: string;
  role: MafiaRole;
  alive: boolean;
  sniperUsed?: boolean;
}

interface MafiaGame {
  ownerId: string;
  round: number;
  phase: "lobby" | "night" | "night-resolving" | "day" | "day-resolving" | "ended";
  players: Map<string, MafiaPlayer>;
  nightActions: Map<string, string>;
  dayVotes: Map<string, string>;
}

interface GuessGame {
  ownerId: string;
  target: number;
  attempts: number;
  messageId: string;
}

interface TriviaGame {
  ownerId: string;
  question: { prompt: string; options: string[]; answer: number };
  answered: Set<string>;
  messageId: string;
}

interface TicTacToeGame {
  ownerId: string;
  xPlayer: string;
  oPlayer?: string;
  board: Array<"X" | "O" | null>;
  turn: "X" | "O";
}

interface RpsGame {
  ownerId: string;
}

const rouletteGames = new Map<string, RouletteGame>();
const mafiaGames = new Map<string, MafiaGame>();
const guessGames = new Map<string, GuessGame>();
const triviaGames = new Map<string, TriviaGame>();
const ticTacToeGames = new Map<string, TicTacToeGame>();
const rpsGames = new Map<string, RpsGame>();

export function hasActiveGame(channelId: string) {
  return rouletteGames.has(channelId)
    || mafiaGames.has(channelId)
    || guessGames.has(channelId)
    || triviaGames.has(channelId)
    || ticTacToeGames.has(channelId)
    || rpsGames.has(channelId);
}

export async function startRoulette(channel: TextChannel, host: User) {
  if (hasActiveGame(channel.id)) throw new Error("توجد لعبة نشطة في هذه القناة.");
  const game: RouletteGame = {
    ownerId: host.id,
    round: 0,
    phase: "lobby",
    players: new Map([[host.id, { id: host.id, name: host.username, alive: true }]]),
    messageId: ""
  };
  rouletteGames.set(channel.id, game);
  try {
    const message = await channel.send({
      embeds: [rouletteLobbyEmbed(game)],
      components: [rouletteLobbyControls()]
    });
    game.messageId = message.id;
  } catch (error) {
    rouletteGames.delete(channel.id);
    throw error;
  }
  game.timer = setTimeout(() => {
    void startRouletteRound(channel, game).catch((error: unknown) => console.error("Could not start roulette:", error));
  }, 30_000);
}

function rouletteLobbyEmbed(game: RouletteGame) {
  const players = [...game.players.values()];
  return new EmbedBuilder()
    .setTitle("روليت · التسجيل")
    .setDescription(`<@${game.ownerId}> بدأ اللعبة. يبدأ الدوران تلقائيًا بعد ٣٠ ثانية.`)
    .addFields({ name: `المشاركون (${players.length})`, value: players.map((player) => `• ${player.name}`).slice(0, 30).join("\n").slice(0, 1000) || "لا يوجد لاعبون" })
    .setColor(0x5865f2);
}

function rouletteLobbyControls() {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("roulette:join").setLabel("انضمام").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("roulette:leave").setLabel("مغادرة").setStyle(ButtonStyle.Secondary)
  );
}

function rouletteRoundControls() {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("roulette:eliminate").setLabel("طرد عشوائي").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("roulette:withdraw").setLabel("انسحاب").setStyle(ButtonStyle.Secondary)
  );
}

async function handleRoulette(interaction: ButtonInteraction) {
  const game = interaction.channelId ? rouletteGames.get(interaction.channelId) : undefined;
  if (!game) {
    await interaction.reply({ content: "لا توجد لعبة روليت نشطة في هذه القناة.", flags: MessageFlags.Ephemeral });
    return;
  }
  const player = game.players.get(interaction.user.id);
  if (interaction.customId === "roulette:join") {
    if (game.phase !== "lobby") {
      await interaction.reply({ content: "انتهى التسجيل لهذه اللعبة.", flags: MessageFlags.Ephemeral });
      return;
    }
    if (player) {
      await interaction.reply({ content: "أنت منضم بالفعل إلى هذه الجولة.", flags: MessageFlags.Ephemeral });
      return;
    }
    game.players.set(interaction.user.id, { id: interaction.user.id, name: interaction.user.username, alive: true });
    await interaction.update({ embeds: [rouletteLobbyEmbed(game)], components: [rouletteLobbyControls()] });
    return;
  }
  if (interaction.customId === "roulette:leave") {
    if (game.phase !== "lobby" || !player) {
      await interaction.reply({ content: "أنت غير مسجل في لعبة الروليت.", flags: MessageFlags.Ephemeral });
      return;
    }
    game.players.delete(player.id);
    if (!game.players.size) {
      clearTimeout(game.timer);
      rouletteGames.delete(interaction.channelId);
      await interaction.update({ embeds: [new EmbedBuilder().setTitle("انتهى التسجيل").setDescription("غادر جميع المشاركين.").setColor(0x747f8d)], components: [] });
      return;
    }
    await interaction.update({ embeds: [rouletteLobbyEmbed(game)], components: [rouletteLobbyControls()] });
    return;
  }
  if (interaction.customId === "roulette:withdraw") {
    if (game.phase !== "active" || !player?.alive) {
      await interaction.reply({ content: "يجب أن تكون لاعبًا حيًا للانسحاب.", flags: MessageFlags.Ephemeral });
      return;
    }
    player.alive = false;
    const survivors = [...game.players.values()].filter((item) => item.alive);
    if (survivors.length <= 1) {
      clearTimeout(game.timer);
      rouletteGames.delete(interaction.channelId);
      await interaction.update({ embeds: [rouletteWinnerEmbed(survivors[0])], components: [] });
      return;
    }
    await interaction.update({ embeds: [roulettePlayersEmbed(game, `${player.name} انسحب من اللعبة.`)], components: [rouletteRoundControls()] });
    return;
  }
  if (interaction.customId !== "roulette:eliminate") return;
  if (game.phase !== "active" || !player?.alive) {
    await interaction.reply({ content: "يجب أن تكون لاعبًا حيًا لبدء الدوران.", flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.deferUpdate();
  const channel = interaction.channel;
  if (channel?.type !== ChannelType.GuildText) throw new Error("قناة لعبة الروليت غير متاحة.");
  await spinRoulette(channel, game);
}

async function startRouletteRound(channel: TextChannel, game: RouletteGame) {
  if (rouletteGames.get(channel.id) !== game || game.phase !== "lobby") return;
  const players = [...game.players.values()].filter((item) => item.alive);
  if (players.length < 2) {
    rouletteGames.delete(channel.id);
    await editRouletteMessage(channel, game, new EmbedBuilder().setTitle("لم تبدأ الروليت").setDescription("يلزم لاعبان على الأقل خلال التسجيل.").setColor(0x747f8d), []);
    return;
  }
  game.phase = "active";
  await spinRoulette(channel, game);
}

async function spinRoulette(channel: TextChannel, game: RouletteGame) {
  if (rouletteGames.get(channel.id) !== game || game.phase === "spinning") return;
  game.phase = "spinning";
  for (const frame of ["🎡 ━━━━━●━━━━━", "🎡 ━━●━━━━━━━━", "🎡 ━━━━━━━●━━━"]) {
    if (rouletteGames.get(channel.id) !== game) return;
    await editRouletteMessage(channel, game, new EmbedBuilder().setTitle("الروليت تدور...").setDescription(frame).setColor(0x5865f2), []);
    await new Promise((resolve) => setTimeout(resolve, 450));
    if (rouletteGames.get(channel.id) !== game) return;
  }
  const alive = [...game.players.values()].filter((item) => item.alive);
  const eliminated = alive[Math.floor(Math.random() * alive.length)];
  eliminated.alive = false;
  game.round++;
  const survivors = [...game.players.values()].filter((item) => item.alive);
  if (survivors.length === 1) {
    rouletteGames.delete(channel.id);
    clearTimeout(game.timer);
    await editRouletteMessage(channel, game, rouletteWinnerEmbed(survivors[0], `${eliminated.name} خرج في الجولة ${game.round}.`), []);
    return;
  }
  game.phase = "active";
  await editRouletteMessage(channel, game, roulettePlayersEmbed(game, `${eliminated.name} خرج في الجولة ${game.round}.`), [rouletteRoundControls()]);
}

function roulettePlayersEmbed(game: RouletteGame, result: string) {
  const players = [...game.players.values()];
  const alive = players.filter((player) => player.alive);
  return new EmbedBuilder()
    .setTitle(`الروليت · الجولة ${game.round}`)
    .setDescription(`${result}\n\n**اللاعبون الباقون:**\n${alive.map((player) => `• ${player.name}`).join("\n")}`)
    .setColor(0x5865f2);
}

function rouletteWinnerEmbed(winner?: RoulettePlayer, result = "") {
  return new EmbedBuilder()
    .setTitle("انتهت الروليت")
    .setDescription(`${result ? `${result}\n\n` : ""}${winner ? `الفائز: **${winner.name}** 🎉` : "لا يوجد فائز."}`)
    .setColor(0x57f287);
}

async function editRouletteMessage(channel: TextChannel, game: RouletteGame, embed: EmbedBuilder, components: ActionRowBuilder<ButtonBuilder>[]) {
  const message = await channel.messages.fetch(game.messageId);
  await message.edit({ embeds: [embed], components });
}

export async function startMafia(channel: TextChannel, host: User) {
  if (hasActiveGame(channel.id)) throw new Error("توجد لعبة نشطة في هذه القناة.");
  await host.send("تأكدنا من إمكانية إرسال رسائل اللعبة إليك.");
  const game: MafiaGame = {
    ownerId: host.id,
    round: 0,
    phase: "lobby",
    players: new Map([[host.id, { id: host.id, name: host.username, role: "villager", alive: true }]]),
    nightActions: new Map(),
    dayVotes: new Map()
  };
  mafiaGames.set(channel.id, game);
  try {
    await channel.send({
      embeds: [mafiaLobbyEmbed(game)],
      components: [mafiaLobbyControls()]
    });
  } catch (error) {
    mafiaGames.delete(channel.id);
    throw error;
  }
}

function mafiaLobbyEmbed(game: MafiaGame) {
  const players = [...game.players.values()];
  return new EmbedBuilder()
    .setTitle("المافيا الذكية · التسجيل")
    .setDescription(`<@${game.ownerId}> بدأ اللعبة. يلزم 4 لاعبين، وتصل الأدوار سرًا إلى الرسائل الخاصة.`)
    .addFields(
      { name: `المشاركون (${players.length}/25)`, value: players.map((player) => `• ${player.name}`).join("\n").slice(0, 1000) || "لا يوجد لاعبون" },
      { name: "الأدوار", value: "مافيا · طبيب · محقق · عمدة · جاسوس · قناص · مواطنون" },
      { name: "طريقة اللعب", value: "تصل الأدوار سرًا إلى أصحابها، وتظهر خيارات اللعب والتصويت في هذه القناة." }
    )
    .setColor(0x5865f2);
}

function mafiaLobbyControls() {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("mafia:join").setLabel("انضمام").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("mafia:start").setLabel("بدء اللعبة").setStyle(ButtonStyle.Success)
  );
}

export async function handleGameButton(interaction: ButtonInteraction) {
  if (interaction.customId.startsWith("roulette:")) return handleRoulette(interaction);
  if (interaction.customId.startsWith("mini:")) return handleMiniGameButton(interaction);
  if (!interaction.customId.startsWith("mafia:")) return false;
  const game = mafiaGames.get(interaction.channelId);
  if (!game || game.phase !== "lobby") {
    await interaction.reply({ content: "لا توجد جلسة تسجيل مافيا نشطة هنا.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (interaction.customId === "mafia:join") {
    if (game.players.has(interaction.user.id)) {
      await interaction.reply({ content: "أنت منضم بالفعل إلى اللعبة.", flags: MessageFlags.Ephemeral });
      return true;
    }
    if (game.players.size >= 25) {
      await interaction.reply({ content: "اكتمل الحد الأقصى للاعبين.", flags: MessageFlags.Ephemeral });
      return true;
    }
    try {
      await interaction.user.send("تم اختبار الرسائل الخاصة. ستصلك معلومات دورك هنا عند بدء المافيا.");
    } catch {
      await interaction.reply({ content: "فعّل الرسائل الخاصة من أعضاء السيرفر ثم حاول الانضمام مجددًا.", flags: MessageFlags.Ephemeral });
      return true;
    }
    game.players.set(interaction.user.id, { id: interaction.user.id, name: interaction.user.username, role: "villager", alive: true });
    await interaction.update({ embeds: [mafiaLobbyEmbed(game)], components: [mafiaLobbyControls()] });
    return true;
  }
  if (interaction.customId === "mafia:start") {
    if (interaction.user.id !== game.ownerId) {
      await interaction.reply({ content: "مقدم اللعبة فقط يستطيع بدءها.", flags: MessageFlags.Ephemeral });
      return true;
    }
    if (game.players.size < 4) {
      await interaction.reply({ content: "تحتاج إلى 4 لاعبين على الأقل.", flags: MessageFlags.Ephemeral });
      return true;
    }
    await interaction.deferUpdate();
    assignMafiaRoles([...game.players.values()]);
    try {
      for (const player of game.players.values()) {
        const user = await interaction.client.users.fetch(player.id);
        await user.send(`دورك في المافيا: **${mafiaRoleName(player.role)}**. حافظ على سرية دورك.`);
        if (player.role === "spy") {
          const mafiaNames = [...game.players.values()].filter((item) => item.role === "mafia").map((item) => item.name);
          await user.send(`أسماء المافيا: ${mafiaNames.join("، ")}`);
        }
      }
    } catch (error) {
      console.error("Could not privately deliver Mafia roles:", error);
      game.players.forEach((player) => { player.role = "villager"; });
      await interaction.message.edit({
        embeds: [new EmbedBuilder().setTitle("تعذر بدء المافيا").setDescription("لم أستطع إرسال دور خاص إلى أحد اللاعبين. تأكدوا من تفعيل الرسائل الخاصة ثم حاولوا مجددًا.").setColor(0xed4245)],
        components: [mafiaLobbyControls()]
      });
      return true;
    }
    game.phase = "night";
    game.round = 1;
    game.nightActions.clear();
    await sendNightChoices(game, interaction.client);
    await interaction.message.edit({
      embeds: [new EmbedBuilder().setTitle("المافيا · الليل الأول").setDescription("الأدوار أُرسلت سرًا لكل لاعب. خيارات اللعب والتصويت تظهر هنا في القناة.").setColor(0x23252c)],
      components: []
    });
    return true;
  }
  return true;
}

export function assignMafiaRoles(players: MafiaPlayer[]) {
  const roles: MafiaRole[] = [];
  const mafiaCount = Math.max(1, Math.floor(players.length / 4));
  for (let index = 0; index < mafiaCount; index++) roles.push("mafia");
  if (roles.length < players.length) roles.push("doctor");
  if (roles.length < players.length) roles.push("detective");
  if (players.length >= 6 && roles.length < players.length) roles.push("mayor");
  if (players.length >= 7 && roles.length < players.length) roles.push("spy");
  if (players.length >= 8 && roles.length < players.length) roles.push("sniper");
  while (roles.length < players.length) roles.push("villager");
  for (let index = roles.length - 1; index > 0; index--) {
    const swap = Math.floor(Math.random() * (index + 1));
    [roles[index], roles[swap]] = [roles[swap], roles[index]];
  }
  players.forEach((player, index) => { player.role = roles[index]; });
}

async function sendNightChoices(game: MafiaGame, client: ButtonInteraction["client"]) {
  const living = [...game.players.values()].filter((player) => player.alive);
  const channel = await client.channels.fetch(gameChannelId(game));
  if (channel?.type !== ChannelType.GuildText) throw new Error("قناة المافيا غير متاحة.");
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`mafia:night:${channel.id}`)
    .setPlaceholder("خيارات الليل · اختر لاعبًا")
    .addOptions(living.slice(0, 25).map((player) => ({ label: player.name.slice(0, 100), value: player.id })));
  await channel.send({
    embeds: [new EmbedBuilder().setTitle(`المافيا · الليل ${game.round}`).setDescription("الأدوار الليلية تختار هدفها من القائمة. الدور نفسه لا يظهر إلا لصاحبه.").setColor(0x23252c)],
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)]
  });
}

function gameChannelId(game: MafiaGame) {
  for (const [channelId, candidate] of mafiaGames) if (candidate === game) return channelId;
  throw new Error("Mafia session is not registered.");
}

export async function handleGameSelect(interaction: StringSelectMenuInteraction) {
  if (interaction.customId.startsWith("mini:")) return handleMiniGameSelect(interaction);
  if (!interaction.customId.startsWith("mafia:")) return false;
  const [, phase, channelId] = interaction.customId.split(":");
  const game = mafiaGames.get(channelId);
  if (!game || game.phase !== phase || interaction.channelId !== channelId) {
    await interaction.reply({ content: "انتهت هذه المرحلة من اللعبة.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const player = game.players.get(interaction.user.id);
  const targetId = interaction.values[0];
  if (!player?.alive || !targetId || !game.players.get(targetId)?.alive) {
    await interaction.reply({ content: "اختيار اللاعب غير صالح.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (phase === "night" && (
    player.role === "villager"
    || player.role === "mayor"
    || player.role === "spy"
    || (player.role === "sniper" && player.sniperUsed)
  )) {
    await interaction.reply({ content: "لا تملك إجراءً ليليًا متاحًا.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const target = game.players.get(targetId)!;
  if (phase === "night" && player.role === "mafia" && target.role === "mafia") {
    await interaction.reply({ content: "لا يمكن استهداف لاعب من المافيا.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (phase === "night" && player.role === "doctor" && target.id === player.id) {
    await interaction.reply({ content: "لا يمكنك اختيار نفسك للحماية.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (phase === "night" && player.role === "sniper" && target.id === player.id) {
    await interaction.reply({ content: "لا يمكنك استهداف نفسك.", flags: MessageFlags.Ephemeral });
    return true;
  }
  const actions = phase === "night" ? game.nightActions : game.dayVotes;
  actions.set(player.id, targetId);
  if (phase === "day") {
    await interaction.reply({
      content: `<@${player.id}> صوّت لإخراج **${target.name}**.`,
      allowedMentions: { users: [player.id] }
    });
  } else {
    await interaction.reply({ content: "تم تسجيل اختيارك الليلي.", flags: MessageFlags.Ephemeral });
  }
  if (phase === "night") await resolveNightIfReady(game, interaction);
  else await resolveDayIfReady(game, interaction);
  return true;
}

async function resolveNightIfReady(game: MafiaGame, interaction: StringSelectMenuInteraction) {
  const living = [...game.players.values()].filter((player) => player.alive);
  const required = living.filter((player) =>
    player.role === "mafia"
    || player.role === "doctor"
    || player.role === "detective"
    || (player.role === "sniper" && !player.sniperUsed)
  );
  if (!required.every((player) => game.nightActions.has(player.id))) return;
  game.phase = "night-resolving";
  await interaction.message.edit({ components: [] });
  const mafiaVotes = required.filter((player) => player.role === "mafia").map((player) => game.nightActions.get(player.id)!);
  const target = mostVoted(mafiaVotes);
  const doctorTarget = required.find((player) => player.role === "doctor")?.id;
  const protectedTarget = doctorTarget ? game.nightActions.get(doctorTarget) : undefined;
  const deaths = new Map<string, MafiaPlayer>();
  const mafiaVictim = target && target !== protectedTarget ? game.players.get(target) : undefined;
  if (mafiaVictim) {
    mafiaVictim.alive = false;
    deaths.set(mafiaVictim.id, mafiaVictim);
  }
  const sniper = required.find((player) => player.role === "sniper");
  const sniperTarget = sniper ? game.nightActions.get(sniper.id) : undefined;
  const sniperVictim = sniperTarget && sniperTarget !== protectedTarget ? game.players.get(sniperTarget) : undefined;
  if (sniperVictim?.alive) {
    sniperVictim.alive = false;
    deaths.set(sniperVictim.id, sniperVictim);
  }
  if (sniper && sniperTarget) sniper.sniperUsed = true;

  const detective = required.find((player) => player.role === "detective");
  if (detective) {
    const detectiveTarget = game.players.get(game.nightActions.get(detective.id) || "");
    if (detectiveTarget) {
      const detectiveUser = await interaction.client.users.fetch(detective.id);
      await detectiveUser.send(`نتيجة التحقيق: **${detectiveTarget.name}** ${detectiveTarget.role === "mafia" ? "من المافيا." : "ليس من المافيا."}`);
    }
  }
  const deadNames = [...deaths.values()].map((player) => player.name);
  const facts = deadNames.length
    ? `${deadNames.join(" و")} ماتوا الليلة.`
    : target || sniperTarget ? "لم يمت أحد؛ الطبيب حمى الهدف." : "لم يقع هجوم.";
  let narration = facts;
  try {
    narration = await askGemini(`اكتب سردًا عربيًا قصيرًا من جملة أو جملتين لهذه الوقائع فقط، ولا تضف أحداثًا أو أسماء غير مذكورة: ${facts}`);
  } catch (error) {
    console.error("AI game narrator unavailable:", error);
    narration += "\n(تعذر استخدام الراوي الذكي؛ عُرض ملخص الوقائع فقط.)";
  }

  const channel = await interaction.client.channels.fetch(gameChannelId(game));
  if (!channel?.isTextBased() || !("send" in channel)) return;
  const outcome = await checkMafiaWinner(game);
  if (outcome) {
    game.phase = "ended";
    mafiaGames.delete(gameChannelId(game));
    await channel.send({ embeds: [new EmbedBuilder().setTitle("المافيا · انتهت اللعبة").setDescription(`${narration}\n\nالفريق الفائز: **${outcome}**`).setColor(0x57f287)] });
    return;
  }
  game.phase = "day";
  game.dayVotes.clear();
  await channel.send({ embeds: [new EmbedBuilder().setTitle(`المافيا · النهار ${game.round}`).setDescription(`${narration}\n\nصوّتوا علنًا من القائمة أدناه.`).setColor(0xfaa61a)] });
  await sendDayChoices(game, interaction);
}

async function sendDayChoices(game: MafiaGame, interaction: StringSelectMenuInteraction) {
  const living = [...game.players.values()].filter((player) => player.alive);
  const options = living.slice(0, 25).map((player) => ({ label: player.name.slice(0, 100), value: player.id }));
  const channel = await interaction.client.channels.fetch(gameChannelId(game));
  if (channel?.type !== ChannelType.GuildText) throw new Error("قناة المافيا غير متاحة.");
  const menu = new StringSelectMenuBuilder().setCustomId(`mafia:day:${gameChannelId(game)}`).setPlaceholder("صوّت علنًا لإخراج لاعب").addOptions(options);
  await channel.send({
    embeds: [new EmbedBuilder().setTitle(`المافيا · تصويت النهار ${game.round}`).setDescription("اختر لاعبًا؛ سيظهر التصويت للجميع.").setColor(0xfaa61a)],
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)]
  });
}

async function resolveDayIfReady(game: MafiaGame, interaction: StringSelectMenuInteraction) {
  const living = [...game.players.values()].filter((player) => player.alive);
  if (!living.every((player) => game.dayVotes.has(player.id))) return;
  game.phase = "day-resolving";
  await interaction.message.edit({ components: [] });
  const weightedVotes = living.flatMap((player) => {
    const vote = game.dayVotes.get(player.id);
    return vote ? Array.from({ length: player.role === "mayor" ? 2 : 1 }, () => vote) : [];
  });
  const target = mostVoted(weightedVotes);
  const eliminated = target ? game.players.get(target) : undefined;
  if (eliminated) eliminated.alive = false;
  const channel = await interaction.client.channels.fetch(gameChannelId(game));
  if (!channel?.isTextBased() || !("send" in channel)) return;
  const outcome = await checkMafiaWinner(game);
  if (outcome) {
    mafiaGames.delete(gameChannelId(game));
    game.phase = "ended";
    await channel.send({ embeds: [new EmbedBuilder().setTitle("المافيا · انتهت اللعبة").setDescription(`${eliminated ? `${eliminated.name} أُخرج بالتصويت. ` : ""}فاز فريق **${outcome}**.`).setColor(0x57f287)] });
    return;
  }
  game.round++;
  game.phase = "night";
  game.nightActions.clear();
  await channel.send({ embeds: [new EmbedBuilder().setTitle(`المافيا · الليل ${game.round}`).setDescription(`${eliminated ? `${eliminated.name} أُخرج بالتصويت. ` : "تعادل التصويت. "}بدأ الليل.`).setColor(0x23252c)] });
  await sendNightChoices(game, interaction.client);
}

function mostVoted(votes: string[]) {
  const counts = new Map<string, number>();
  votes.forEach((vote) => counts.set(vote, (counts.get(vote) ?? 0) + 1));
  const highest = Math.max(0, ...counts.values());
  const winners = [...counts].filter(([, count]) => count === highest);
  return highest > 0 && winners.length === 1 ? winners[0][0] : undefined;
}

async function checkMafiaWinner(game: MafiaGame) {
  const alive = [...game.players.values()].filter((player) => player.alive);
  const mafia = alive.filter((player) => player.role === "mafia").length;
  if (!mafia) return "المواطنون";
  if (mafia >= alive.length - mafia) return "المافيا";
  return undefined;
}

function mafiaRoleName(role: MafiaRole) {
  return {
    mafia: "مافيا",
    doctor: "طبيب",
    detective: "محقق",
    mayor: "عمدة",
    spy: "جاسوس",
    sniper: "قناص",
    villager: "مواطن"
  }[role];
}

export async function startSelectedGame(channel: TextChannel, host: User, gameName: string) {
  switch (gameName) {
    case "mafia":
      await startMafia(channel, host);
      return;
    case "roulette":
      await startRoulette(channel, host);
      return;
    case "guess":
      await startNumberGuess(channel, host);
      return;
    case "trivia":
      await startTrivia(channel, host);
      return;
    case "tictactoe":
      await startTicTacToe(channel, host);
      return;
    case "rps":
      await startRockPaperScissors(channel, host);
      return;
    default:
      throw new Error("اللعبة المختارة غير صالحة.");
  }
}

export async function stopActiveGame(channel: TextChannel, userId: string, canManage: boolean) {
  const game = rouletteGames.get(channel.id)
    ?? mafiaGames.get(channel.id)
    ?? guessGames.get(channel.id)
    ?? triviaGames.get(channel.id)
    ?? ticTacToeGames.get(channel.id)
    ?? rpsGames.get(channel.id);
  if (!game) throw new Error("لا توجد لعبة نشطة في هذه القناة.");
  if (game.ownerId !== userId && !canManage) throw new Error("مقدم اللعبة أو الإدارة فقط يستطيع إيقافها.");

  const roulette = rouletteGames.get(channel.id);
  if (roulette) clearTimeout(roulette.timer);
  rouletteGames.delete(channel.id);
  mafiaGames.delete(channel.id);
  guessGames.delete(channel.id);
  triviaGames.delete(channel.id);
  ticTacToeGames.delete(channel.id);
  rpsGames.delete(channel.id);
  await channel.send({ embeds: [new EmbedBuilder().setTitle("تم إيقاف اللعبة").setDescription("أوقف مقدم اللعبة أو أحد أفراد الإدارة هذه الجلسة.").setColor(0xed4245)] });
}

async function startNumberGuess(channel: TextChannel, host: User) {
  if (hasActiveGame(channel.id)) throw new Error("توجد لعبة نشطة في هذه القناة.");
  const game: GuessGame = {
    ownerId: host.id,
    target: Math.floor(Math.random() * 10) + 1,
    attempts: 0,
    messageId: ""
  };
  guessGames.set(channel.id, game);
  try {
    const message = await channel.send({
      embeds: [new EmbedBuilder().setTitle("خمن الرقم").setDescription(`${host} بدأ تحدي تخمين رقم من 1 إلى 10. اختر رقمًا؛ أول إجابة صحيحة تفوز.`).setColor(0x5865f2)],
      components: [numberGuessMenu(channel.id)]
    });
    game.messageId = message.id;
  } catch (error) {
    guessGames.delete(channel.id);
    throw error;
  }
}

function numberGuessMenu(channelId: string) {
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`mini:guess:${channelId}`)
      .setPlaceholder("اختر رقمًا من 1 إلى 10")
      .addOptions(Array.from({ length: 10 }, (_, index) => ({ label: String(index + 1), value: String(index + 1) })))
  );
}

const triviaQuestions = [
  { prompt: "ما عاصمة اليابان؟", options: ["طوكيو", "سيول", "بكين", "بانكوك"], answer: 0 },
  { prompt: "ما الكوكب المعروف بالكوكب الأحمر؟", options: ["الزهرة", "المريخ", "زحل", "عطارد"], answer: 1 },
  { prompt: "كم يساوي 7 × 8؟", options: ["54", "56", "58", "64"], answer: 1 },
  { prompt: "ما أكبر محيط على الأرض؟", options: ["الأطلسي", "الهندي", "الهادئ", "المتجمد الشمالي"], answer: 2 },
  { prompt: "ما اللغة الرسمية في البرازيل؟", options: ["الإسبانية", "البرتغالية", "الفرنسية", "الإنجليزية"], answer: 1 }
];

async function startTrivia(channel: TextChannel, host: User) {
  if (hasActiveGame(channel.id)) throw new Error("توجد لعبة نشطة في هذه القناة.");
  const question = triviaQuestions[Math.floor(Math.random() * triviaQuestions.length)];
  const game: TriviaGame = { ownerId: host.id, question, answered: new Set(), messageId: "" };
  triviaGames.set(channel.id, game);
  try {
    const message = await channel.send({
      embeds: [new EmbedBuilder().setTitle("معلومات عامة").setDescription(`${host} بدأ تحديًا سريعًا!\n\n**${question.prompt}**`).setColor(0x5865f2)],
      components: [triviaMenu(channel.id, question.options)]
    });
    game.messageId = message.id;
  } catch (error) {
    triviaGames.delete(channel.id);
    throw error;
  }
}

function triviaMenu(channelId: string, options: string[]) {
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`mini:trivia:${channelId}`)
      .setPlaceholder("اختر الإجابة")
      .addOptions(options.map((label, index) => ({ label, value: String(index) })))
  );
}

async function startTicTacToe(channel: TextChannel, host: User) {
  if (hasActiveGame(channel.id)) throw new Error("توجد لعبة نشطة في هذه القناة.");
  const game: TicTacToeGame = { ownerId: host.id, xPlayer: host.id, board: Array(9).fill(null), turn: "X" };
  ticTacToeGames.set(channel.id, game);
  try {
    await channel.send({
      embeds: [ticTacToeEmbed(game, "بانتظار لاعب ثانٍ للانضمام.")],
      components: [ticTacToeJoinButton(channel.id)]
    });
  } catch (error) {
    ticTacToeGames.delete(channel.id);
    throw error;
  }
}

function ticTacToeJoinButton(channelId: string) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`mini:ttt:join:${channelId}`).setLabel("انضمام").setStyle(ButtonStyle.Primary)
  );
}

function ticTacToeControls(channelId: string, game: TicTacToeGame) {
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let start = 0; start < 9; start += 5) {
    const row = new ActionRowBuilder<ButtonBuilder>();
    for (let index = start; index < Math.min(start + 5, 9); index++) {
      const mark = game.board[index];
      row.addComponents(new ButtonBuilder()
        .setCustomId(`mini:ttt:cell:${channelId}:${index}`)
        .setLabel(mark ?? String(index + 1))
        .setStyle(mark === "X" ? ButtonStyle.Primary : mark === "O" ? ButtonStyle.Danger : ButtonStyle.Secondary)
        .setDisabled(Boolean(mark) || !game.oPlayer));
    }
    rows.push(row);
  }
  return rows;
}

function ticTacToeEmbed(game: TicTacToeGame, status: string) {
  return new EmbedBuilder()
    .setTitle("إكس-أو")
    .setDescription(`${status}\n\n**X:** <@${game.xPlayer}>${game.oPlayer ? `\n**O:** <@${game.oPlayer}>` : "\n**O:** بانتظار لاعب"}${game.oPlayer ? `\n\nالدور على <@${game.turn === "X" ? game.xPlayer : game.oPlayer}>` : ""}`)
    .setColor(0x5865f2);
}

function tictactoeWinner(board: TicTacToeGame["board"]) {
  const lines = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  return lines.map(([a, b, c]) => board[a] && board[a] === board[b] && board[a] === board[c] ? board[a] : null).find(Boolean) ?? null;
}

async function startRockPaperScissors(channel: TextChannel, host: User) {
  if (hasActiveGame(channel.id)) throw new Error("توجد لعبة نشطة في هذه القناة.");
  rpsGames.set(channel.id, { ownerId: host.id });
  try {
    await channel.send({
      embeds: [new EmbedBuilder().setTitle("حجر ورقة مقص").setDescription(`${host} يتحدى البوت! اختر حركتك.`).setColor(0x5865f2)],
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`mini:rps:move:${channel.id}:rock`).setLabel("حجر").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`mini:rps:move:${channel.id}:paper`).setLabel("ورقة").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`mini:rps:move:${channel.id}:scissors`).setLabel("مقص").setStyle(ButtonStyle.Success)
      )]
    });
  } catch (error) {
    rpsGames.delete(channel.id);
    throw error;
  }
}

async function handleMiniGameButton(interaction: ButtonInteraction) {
  const [, gameType, action, channelId, value] = interaction.customId.split(":");
  if (channelId !== interaction.channelId) {
    await interaction.reply({ content: "هذا الزر تابع لقناة أخرى.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (gameType === "ttt") {
    const game = ticTacToeGames.get(channelId);
    if (!game) {
      await interaction.reply({ content: "انتهت لعبة إكس-أو.", flags: MessageFlags.Ephemeral });
      return true;
    }
    if (action === "join") {
      if (game.oPlayer || interaction.user.id === game.xPlayer) {
        await interaction.reply({ content: "لا يمكنك الانضمام إلى هذه اللعبة.", flags: MessageFlags.Ephemeral });
        return true;
      }
      game.oPlayer = interaction.user.id;
      await interaction.update({ embeds: [ticTacToeEmbed(game, "بدأت اللعبة!")], components: ticTacToeControls(channelId, game) });
      return true;
    }
    if (action !== "cell" || value === undefined || !game.oPlayer) {
      await interaction.reply({ content: "اللعبة لم تبدأ بعد.", flags: MessageFlags.Ephemeral });
      return true;
    }
    const index = Number(value);
    const expectedPlayer = game.turn === "X" ? game.xPlayer : game.oPlayer;
    if (interaction.user.id !== expectedPlayer || !Number.isInteger(index) || index < 0 || index > 8 || game.board[index]) {
      await interaction.reply({ content: "هذا ليس دورك أو أن الخانة غير متاحة.", flags: MessageFlags.Ephemeral });
      return true;
    }
    game.board[index] = game.turn;
    const winner = tictactoeWinner(game.board);
    if (winner) {
      const winnerId = winner === "X" ? game.xPlayer : game.oPlayer;
      ticTacToeGames.delete(channelId);
      await interaction.update({ embeds: [ticTacToeEmbed(game, `فاز <@${winnerId}>!`)], components: [] });
      return true;
    }
    if (game.board.every(Boolean)) {
      ticTacToeGames.delete(channelId);
      await interaction.update({ embeds: [ticTacToeEmbed(game, "تعادل!")], components: [] });
      return true;
    }
    game.turn = game.turn === "X" ? "O" : "X";
    await interaction.update({ embeds: [ticTacToeEmbed(game, "اللعب مستمر.")], components: ticTacToeControls(channelId, game) });
    return true;
  }
  if (gameType === "rps") {
    const game = rpsGames.get(channelId);
    const moves = ["rock", "paper", "scissors"] as const;
    const userMove = moves.find((move) => move === value);
    if (!game || action !== "move" || !userMove) {
      await interaction.reply({ content: "انتهت لعبة حجر ورقة مقص.", flags: MessageFlags.Ephemeral });
      return true;
    }
    if (interaction.user.id !== game.ownerId) {
      await interaction.reply({ content: "هذه الجولة مخصصة لمن بدأ التحدي.", flags: MessageFlags.Ephemeral });
      return true;
    }
    const names = { rock: "حجر", paper: "ورقة", scissors: "مقص" };
    const computer = moves[Math.floor(Math.random() * moves.length)];
    const result = userMove === computer ? "تعادل!" :
      (userMove === "rock" && computer === "scissors") || (userMove === "paper" && computer === "rock") || (userMove === "scissors" && computer === "paper")
        ? `<@${interaction.user.id}> فاز!` : "فاز البوت!";
    rpsGames.delete(channelId);
    await interaction.update({
      embeds: [new EmbedBuilder().setTitle("حجر ورقة مقص · النتيجة").setDescription(`${interaction.user} اختار **${names[userMove]}**\nالبوت اختار **${names[computer]}**\n\n${result}`).setColor(0x57f287)],
      components: []
    });
    return true;
  }
  return false;
}

async function handleMiniGameSelect(interaction: StringSelectMenuInteraction) {
  const [, gameType, channelId] = interaction.customId.split(":");
  if (channelId !== interaction.channelId) {
    await interaction.reply({ content: "هذا الاختيار تابع لقناة أخرى.", flags: MessageFlags.Ephemeral });
    return true;
  }
  if (gameType === "guess") {
    const game = guessGames.get(channelId);
    const guess = Number(interaction.values[0]);
    if (!game || !Number.isInteger(guess) || guess < 1 || guess > 10) {
      await interaction.reply({ content: "انتهى التحدي أو أن الرقم غير صالح.", flags: MessageFlags.Ephemeral });
      return true;
    }
    game.attempts++;
    if (guess === game.target) {
      guessGames.delete(channelId);
      await interaction.update({
        embeds: [new EmbedBuilder().setTitle("خمن الرقم · انتهى التحدي").setDescription(`<@${interaction.user.id}> خمن الرقم **${game.target}** بعد ${game.attempts} محاولة!`).setColor(0x57f287)],
        components: []
      });
    } else {
      await interaction.reply({ content: `${interaction.user} اختار رقمًا غير صحيح. المحاولات: ${game.attempts}`, allowedMentions: { users: [interaction.user.id] } });
    }
    return true;
  }
  if (gameType === "trivia") {
    const game = triviaGames.get(channelId);
    const answer = Number(interaction.values[0]);
    if (!game || !Number.isInteger(answer) || answer < 0 || answer >= game.question.options.length || game.answered.has(interaction.user.id)) {
      await interaction.reply({ content: "انتهت الجولة أو سبق أن أجبت.", flags: MessageFlags.Ephemeral });
      return true;
    }
    if (answer === game.question.answer) {
      triviaGames.delete(channelId);
      await interaction.update({
        embeds: [new EmbedBuilder().setTitle("معلومات عامة · إجابة صحيحة").setDescription(`أجاب <@${interaction.user.id}> بشكل صحيح: **${game.question.options[answer]}**`).setColor(0x57f287)],
        components: []
      });
    } else {
      game.answered.add(interaction.user.id);
      await interaction.reply({ content: `${interaction.user} إجابة غير صحيحة.`, allowedMentions: { users: [interaction.user.id] } });
    }
    return true;
  }
  return false;
}
