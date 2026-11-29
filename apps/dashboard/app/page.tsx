"use client";

import { useEffect, useState } from "react";

type ModuleKey = "moderation" | "tickets" | "levels" | "games" | "ai";
type Guild = { id: string; name: string; icon: string | null; memberCount: number };
type Settings = {
  modules: Record<ModuleKey, boolean>;
  prefixes: string[];
  aliases: Record<string, string[]>;
  commandRoles: Record<string, string[]>;
  commandPoints: Record<string, number>;
  commandUsagePoints: number;
  ticketClaimPoints: number;
  logChannelId?: string | null;
  welcomeChannelId?: string | null;
  levelRewards: Record<string, string>;
  levelSettings: { cooldownSeconds: number; minXp: number; maxXp: number };
  embeds: Record<string, { title: string; description: string; color: string }>;
  aiChangelog: Array<{ id: string; source: string; description: string; at: string; snapshot?: string }>;
};

const defaultSettings: Settings = {
  modules: { moderation: true, tickets: true, levels: true, games: true, ai: true },
  prefixes: ["+"],
  aliases: {},
  commandRoles: {},
  commandPoints: {},
  commandUsagePoints: 1,
  ticketClaimPoints: 5,
  levelRewards: {},
  levelSettings: { cooldownSeconds: 60, minXp: 10, maxXp: 20 },
  embeds: {},
  aiChangelog: []
};

const moduleItems: Array<{ key: ModuleKey; name: string; arabic: string; icon: string }> = [
  { key: "moderation", name: "Moderation", arabic: "الإدارة والحماية", icon: "🛡" },
  { key: "tickets", name: "Tickets", arabic: "نظام التكتات", icon: "🎫" },
  { key: "levels", name: "Levels", arabic: "نظام المستويات", icon: "◆" },
  { key: "games", name: "Games", arabic: "الألعاب التفاعلية", icon: "⌁" },
  { key: "ai", name: "AI System", arabic: "الذكاء الاصطناعي", icon: "✦" }
];

const navItems = [
  ["overview", "▦", "نظرة عامة"],
  ["commands", "⌘", "الأوامر والصلاحيات"],
  ["embeds", "◫", "محرر الإيمبد"],
  ["tickets", "▱", "التكتات"],
  ["levels", "▲", "المستويات"],
  ["games", "◉", "الألعاب"],
  ["ai", "✦", "سجل الذكاء الاصطناعي"]
] as const;

export default function Dashboard() {
  const [active, setActive] = useState("overview");
  const [apiStatus, setApiStatus] = useState("checking");
  const [user, setUser] = useState<{ id: string; username: string; avatar: string | null } | null>(null);
  const [guilds, setGuilds] = useState<Guild[]>([]);
  const [selectedGuild, setSelectedGuild] = useState("");
  const [status, setStatus] = useState({ guilds: 0, members: 0, ping: 0, bot: false });
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const url = new URL(window.location.href);
    const oauth = url.searchParams.get("oauth");
    const invite = url.searchParams.get("invite");
    if (oauth === "not_configured") {
      setError("تسجيل دخول Discord غير مكتمل. أكمل DISCORD_CLIENT_ID وDISCORD_CLIENT_SECRET في ملف .env.");
    } else if (oauth === "invalid_state" || oauth === "failed") {
      setError("فشل تسجيل الدخول عبر Discord. تحقق من بيانات التطبيق ورابط إعادة التوجيه.");
    } else if (oauth === "connected") {
      setNotice("تم تسجيل الدخول عبر Discord.");
    } else if (invite === "not_configured") {
      setError("إضافة البوت غير مهيأة. تحقق من DISCORD_CLIENT_ID في ملف .env.");
    }
    if (oauth || invite) {
      url.searchParams.delete("oauth");
      url.searchParams.delete("invite");
      window.history.replaceState(null, "", url.pathname + url.search);
    }
  }, []);

  useEffect(() => {
    const load = async () => {
      try {
        const [health, statusResult, guildResult, userResult] = await Promise.all([
          fetch("/api/health"),
          fetch("/api/dashboard/status"),
          fetch("/api/dashboard/guilds"),
          fetch("/api/auth/me")
        ]);
        setApiStatus(health.ok ? "online" : "offline");
        if (statusResult.ok) setStatus(await statusResult.json());
        if (userResult.ok) setUser((await userResult.json()).user);
        if (guildResult.ok) {
          const list = await guildResult.json() as Guild[];
          setGuilds(list);
          setSelectedGuild((current) => current || list[0]?.id || "");
        }
      } catch {
        setApiStatus("offline");
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!selectedGuild) return;
    fetch(`/api/dashboard/guilds/${selectedGuild}`)
      .then((response) => response.ok ? response.json() : null)
      .then((value) => {
        if (!value) return;
        const merged = { ...defaultSettings, ...value, levelSettings: { ...defaultSettings.levelSettings, ...value.levelSettings } } as Settings;
        setSettings(merged);
      })
      .catch(() => undefined);
  }, [selectedGuild]);

  async function saveSettings(patch: Partial<Settings>) {
    if (!selectedGuild) {
      setError("أضف البوت إلى سيرفر تملكه أو تديره أولًا.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/dashboard/guilds/${selectedGuild}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch)
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "تعذر حفظ الإعدادات.");
      setSettings({ ...settings, ...result, levelSettings: { ...settings.levelSettings, ...result.levelSettings } });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر حفظ الإعدادات.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleModule(module: ModuleKey) {
    await saveSettings({ modules: { ...settings.modules, [module]: !settings.modules[module] } });
  }

  async function runAiAction(action: "ai-edit" | "rollback", requestText?: string) {
    if (!selectedGuild) {
      setError("اختر سيرفرًا أولًا.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/dashboard/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guildId: selectedGuild, ...(requestText ? { request: requestText } : {}) })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "تعذر تنفيذ طلب الذكاء الاصطناعي.");
      setNotice("تم إرسال التعديل كمسودة للمراجعة. لن يتغير شيء حتى توافق عليه في Discord.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "تعذر تنفيذ طلب الذكاء الاصطناعي.");
    } finally {
      setSaving(false);
    }
  }

  const selected = guilds.find((guild) => guild.id === selectedGuild);

  return (
    <main className="dashboard">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">S</span>
          <div><strong>SYSTEM</strong><small>BOT CONTROL</small></div>
        </div>
        <nav>
          {(guilds.length ? navItems : navItems.slice(0, 1)).map(([key, icon, label]) => (
            <button key={key} className={active === key ? "nav-item active" : "nav-item"} onClick={() => setActive(key)}>
              <span>{icon}</span>{label}
            </button>
          ))}
        </nav>
        <div className="sidebar-status">
          <span className={`pulse ${apiStatus}`} />
          <div><b>البوت متصل</b><small>{status.ping}ms latency</small></div>
        </div>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <label className="server-picker">
            <span className="server-icon">{selected?.name?.[0] || "S"}</span>
            <span className="server-name"><small>السيرفر المحدد</small><b>{selected?.name || "اختر سيرفرًا"}</b></span>
            <select aria-label="اختر السيرفر" value={selectedGuild} onChange={(event) => setSelectedGuild(event.target.value)}>
              {guilds.map((guild) => <option key={guild.id} value={guild.id}>{guild.name}</option>)}
              {!guilds.length && <option value="">لا توجد سيرفرات متاحة</option>}
            </select>
          </label>
          <div className="top-actions">
            <button className="icon-button" title="الإشعارات">◌</button>
            {user ? <><span className="user-name">{user.username}</span><button className="oauth" onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); location.reload(); }}>خروج</button></> : <a href="/api/auth/discord" className="oauth">تسجيل دخول Discord</a>}
          </div>
        </header>

        <div className="content" dir="rtl">
          {!guilds.length && <AccessGate signedIn={!!user} />}
          {!!guilds.length && <>
          {active === "overview" && (
            <>
              <div className="title-row"><div><small>لوحة التحكم</small><h1>نظرة عامة</h1></div></div>
              <div className="stats">
                <article><span className="stat-icon">♙</span><div><small>أعضاء السيرفر</small><strong>{status.members.toLocaleString("ar")}</strong></div><em>+12.5%</em></article>
                <article><span className="stat-icon">▦</span><div><small>السيرفرات</small><strong>{status.guilds}</strong></div></article>
                <article><span className="stat-icon">↯</span><div><small>زمن الاستجابة</small><strong>{status.ping}ms</strong></div></article>
                <article><span className="stat-icon">●</span><div><small>حالة البوت</small><strong>{apiStatus === "online" ? "متصل" : "غير متصل"}</strong></div></article>
              </div>
              <div className="section-heading"><div><h2>أنظمة البوت</h2><p>تحكم سريع في الأنظمة المتاحة</p></div></div>
              <div className="module-grid">
                {moduleItems.map((module) => (
                  <article className="module-card" key={module.key}>
                    <div className="module-top"><span className="module-icon">{module.icon}</span><button className={settings.modules[module.key] ? "toggle on" : "toggle"} onClick={() => void toggleModule(module.key)}><span /></button></div>
                    <h3>{module.arabic}</h3>
                    <p>{module.name}</p>
                  </article>
                ))}
              </div>
            </>
          )}

          {active === "commands" && <CommandsPage settings={settings} save={saveSettings} saving={saving} />}
          {active === "embeds" && <EmbedPage settings={settings} save={saveSettings} saving={saving} />}
          {active === "tickets" && <TicketSettingsPage settings={settings} save={saveSettings} saving={saving} />}
          {active === "levels" && <LevelSettingsPage settings={settings} save={saveSettings} saving={saving} />}
          {active === "games" && <GamesPage />}
          {active === "ai" && <AiLogPage entries={settings.aiChangelog} saving={saving} onEdit={(request) => runAiAction("ai-edit", request)} onRollback={() => runAiAction("rollback")} />}
          </>}
        </div>
        {error && <div className="toast-error" role="alert">{error}</div>}
        {notice && <div className="toast-success" role="status">{notice}</div>}
      </section>
    </main>
  );
}

function AccessGate({ signedIn }: { signedIn: boolean }) {
  return <div className="access-gate" dir="rtl">
    <span>♙</span>
    <h1>{signedIn ? "لا توجد سيرفرات قابلة للإدارة" : "سجّل الدخول للبدء"}</h1>
    <p>{signedIn
      ? "لن تظهر أدوات التعديل إلا للسيرفرات التي تملك فيها صلاحية إدارة السيرفر ويكون البوت موجودًا فيها."
      : "سجّل الدخول بحساب Discord يملك صلاحية إدارة السيرفر. لن تظهر أدوات التعديل لبقية الأعضاء."}</p>
    <div>
      {!signedIn && <a className="oauth" href="/api/auth/discord">تسجيل الدخول عبر Discord</a>}
      <a className="primary access-link" href="/api/auth/discord/invite">إضافة البوت إلى سيرفر</a>
    </div>
  </div>;
}

function CommandsPage({ settings, save, saving }: { settings: Settings; save: (patch: Partial<Settings>) => Promise<void>; saving: boolean }) {
  const commands = [
    ["ban", "حظر عضو"],
    ["kick", "طرد عضو"],
    ["mute", "إيقاف العضو مؤقتًا"],
    ["role", "إضافة أو إزالة رتبة"],
    ["play", "الألعاب"],
    ["stop-game", "إيقاف اللعبة"],
    ["rank", "عرض المستوى"]
  ];
  return <>
    <div className="title-row"><div><small>الإعدادات</small><h1>الأوامر والصلاحيات</h1></div><button className="primary" disabled={saving} onClick={() => void save({ aliases: settings.aliases, commandRoles: settings.commandRoles })}>{saving ? "جارٍ الحفظ..." : "حفظ الإعدادات"}</button></div>
    <p className="hint">عدّل البادئات والاختصارات والرتب المسموح بها. اترك الرتب فارغة لاستخدام صلاحيات Discord الافتراضية.</p>
    <div className="settings-form compact-form">
      <label>بادئات الأوامر<input defaultValue={settings.prefixes.join(", ")} onBlur={(event) => {
        const prefixes = event.currentTarget.value.split(",").map((value) => value.trim()).filter(Boolean);
        void save({ prefixes });
      }} placeholder="! , ?" /></label>
    </div>
    <div className="data-card"><table><thead><tr><th>الأمر</th><th>الوصف</th><th>الاختصارات</th><th>معرّفات الرتب</th></tr></thead><tbody>
      {commands.map(([command, description]) => <tr key={command}><td><code>/{command}</code></td><td>{description}</td>
        <td><input className="table-input" defaultValue={(settings.aliases[command] || []).join(", ")} onBlur={(event) => {
          const aliases = { ...settings.aliases, [command]: event.currentTarget.value.split(",").map((value) => value.trim()).filter(Boolean) };
          void save({ aliases });
        }} /></td>
        <td><input className="table-input" defaultValue={(settings.commandRoles[command] || []).join(", ")} onBlur={(event) => {
          const commandRoles = { ...settings.commandRoles, [command]: event.currentTarget.value.split(",").map((value) => value.trim()).filter(Boolean) };
          void save({ commandRoles });
        }} /></td>
      </tr>)}
    </tbody></table></div>
  </>;
}

function EmbedPage({ settings, save, saving }: { settings: Settings; save: (patch: Partial<Settings>) => Promise<void>; saving: boolean }) {
  const initial = settings.embeds.welcome || { title: "مرحبًا بك في السيرفر", description: "نتمنى لك وقتًا ممتعًا معنا.\nاقرأ القوانين وابدأ رحلتك.", color: "#5865f2" };
  const [draft, setDraft] = useState(initial);
  return <>
    <div className="title-row"><div><small>التصميم</small><h1>محرر الإيمبد</h1></div><button className="primary" disabled={saving} onClick={() => void save({ embeds: { ...settings.embeds, welcome: draft } })}>{saving ? "جارٍ الحفظ..." : "حفظ الرسالة"}</button></div>
    <div className="embed-editor">
      <div className="editor-panel">
        <label>العنوان<input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
        <label>الوصف<textarea value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></label>
        <label>لون الإيمبد<div className="color-row"><input type="color" value={draft.color} onChange={(event) => setDraft({ ...draft, color: event.target.value })} /><span>{draft.color.toUpperCase()}</span></div></label>
      </div>
      <div className="preview-panel"><small>معاينة Discord</small><div className="discord-message"><div className="avatar">S</div><div><b>SYSTEM <span>BOT</span></b><div className="discord-embed" style={{ borderColor: draft.color }}><strong>{draft.title}</strong><p>{draft.description.split("\n").map((line, index) => <span key={index}>{line}<br /></span>)}</p></div></div></div></div>
    </div>
  </>;
}

function TicketSettingsPage({ settings, save, saving }: { settings: Settings; save: (patch: Partial<Settings>) => Promise<void>; saving: boolean }) {
  const [draft, setDraft] = useState({
    logChannelId: settings.logChannelId || "",
    welcomeChannelId: settings.welcomeChannelId || ""
  });
  return <>
    <div className="title-row"><div><small>إعدادات النظام</small><h1>إدارة التكتات</h1></div><button className="primary" disabled={saving} onClick={() => void save({
      logChannelId: draft.logChannelId || null,
      welcomeChannelId: draft.welcomeChannelId || null
    })}>{saving ? "جارٍ الحفظ..." : "حفظ القنوات"}</button></div>
    <p className="hint">أنشئ وعدّل قوالب التكت من Discord عبر /setting ثم التكتات.</p>
    <h2>قنوات السجلات والترحيب</h2>
    <div className="settings-form">
      <label>معرّف روم السجلات<input value={draft.logChannelId} onChange={(event) => setDraft({ ...draft, logChannelId: event.target.value })} placeholder="Text channel ID" /></label>
      <label>معرّف روم الترحيب<input value={draft.welcomeChannelId} onChange={(event) => setDraft({ ...draft, welcomeChannelId: event.target.value })} placeholder="Text channel ID" /></label>
    </div>
    <p className="hint">نشر اللوحات وإدارة القوالب متاحان لمالك السيرفر والإدارة فقط.</p>
  </>;
}

function LevelSettingsPage({ settings, save, saving }: { settings: Settings; save: (patch: Partial<Settings>) => Promise<void>; saving: boolean }) {
  const [draft, setDraft] = useState(settings.levelSettings);
  const [rewards, setRewards] = useState(Object.entries(settings.levelRewards).map(([level, role]) => `${level}:${role}`).join("\n"));
  function parseRewards() {
    return Object.fromEntries(rewards.split("\n").map((row) => row.split(":").map((part) => part.trim())).filter(([level, role]) => !!level && !!role));
  }
  return <>
    <div className="title-row"><div><small>إعدادات النظام</small><h1>المستويات والخبرة</h1></div><button className="primary" disabled={saving} onClick={() => void save({
      levelSettings: draft,
      levelRewards: parseRewards()
    })}>{saving ? "جارٍ الحفظ..." : "حفظ الإعدادات"}</button></div>
    <div className="settings-form">
      <label>مدة الانتظار بالثواني<input type="number" min="1" value={draft.cooldownSeconds} onChange={(event) => setDraft({ ...draft, cooldownSeconds: Number(event.target.value) })} /></label>
      <label>أقل XP للرسالة<input type="number" min="1" value={draft.minXp} onChange={(event) => setDraft({ ...draft, minXp: Number(event.target.value) })} /></label>
      <label>أعلى XP للرسالة<input type="number" min="1" value={draft.maxXp} onChange={(event) => setDraft({ ...draft, maxXp: Number(event.target.value) })} /></label>
      <label>مكافآت الرتب<textarea className="reward-input" value={rewards} onChange={(event) => setRewards(event.target.value)} placeholder={"5:RoleId\n10:RoleId"} /></label>
    </div>
    <p className="hint">اكتب مكافأة واحدة في كل سطر بصيغة المستوى:معرّف_الرتبة. الترتيب يعرض بالأمر /rank.</p>
  </>;
}

function GamesPage() {
  return <>
    <div className="title-row"><div><small>الأنظمة التفاعلية</small><h1>الألعاب</h1></div></div>
    <div className="module-grid">
      <article className="module-card"><div className="module-icon">◉</div><h3>الروليت</h3><p>جولات ومشاركون عبر الأزرار</p></article>
      <article className="module-card"><div className="module-icon">♟</div><h3>المافيا</h3><p>أدوار وتصويت بين اللاعبين</p></article>
    </div>
    <p className="hint">ابدأ من /play أو استخدم +مافيا و+روليت.</p>
  </>;
}

function AiLogPage({ entries, saving, onEdit, onRollback }: {
  entries: Settings["aiChangelog"];
  saving: boolean;
  onEdit: (request: string) => Promise<void>;
  onRollback: () => Promise<void>;
}) {
  const [request, setRequest] = useState("");
  return <>
    <div className="title-row"><div><small>سجل النشاط</small><h1>الذكاء الاصطناعي</h1></div><button className="primary" disabled={saving || !entries.some((entry) => !!entry.snapshot)} onClick={() => void onRollback()}>استرجاع آخر نسخة</button></div>
    <div className="settings-form ai-form">
      <label>طلب تعديل إعدادات البوت<textarea value={request} onChange={(event) => setRequest(event.target.value)} placeholder="مثال: غيّر بادئة الأوامر إلى ؟" /></label>
      <button className="primary" disabled={saving || request.trim().length === 0} onClick={() => void onEdit(request.trim())}>{saving ? "جارٍ الإعداد..." : "إنشاء مسودة للمراجعة"}</button>
      <p className="hint">يصل التغيير كمسودة إلى Discord. لا يُطبّق حتى تضغط «+ موافق» أو تكتبها؛ «+ غير موافق» يرفضه. التعديل يقتصر على الإعدادات ولا يشغّل كودًا مولّدًا.</p>
    </div>
    {entries.length ? <div className="data-card"><table><thead><tr><th>الوصف</th><th>المصدر</th><th>التاريخ</th></tr></thead><tbody>{[...entries].reverse().map((entry) => <tr key={entry.id}><td>{entry.description}</td><td>{entry.source}</td><td>{new Date(entry.at).toLocaleString("ar")}</td></tr>)}</tbody></table></div> : <div className="empty-card"><span>✦</span><h2>لا توجد تغييرات بعد</h2><p>سيظهر سجل تعديلات المالك هنا.</p></div>}
  </>;
}
