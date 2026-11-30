// The plugins.notemd.net landing page — a self-contained HTML document served
// by the registry worker at `GET /`. Style tokens mirror the main site
// (notemd.net): dark sticky nav, paper background, Playfair serif headings,
// Courier Prime mono accents, amber (#F59E0B) primary.
//
// The plugin cards are rendered client-side from `/api/index.json`, so the page
// always reflects the currently-published versions with no redeploy. Copy is
// bilingual (EN / 中文) via an inline dictionary; the per-plugin "how to use"
// entry strings live in ENTRY_MAP (keyed by plugin id, both languages), derived
// from each plugin manifest's `contributes.menus.location`.

const SITE = 'https://notemd.net'

const LOGO_SVG = '<svg width="24" height="24" viewBox="4 4 56 56" aria-hidden="true"><defs><linearGradient id="notemd-bg" x1="0.25" y1="0" x2="0.75" y2="1"><stop offset="0" stop-color="#DFE7E2"/><stop offset="1" stop-color="#B6C5BC"/></linearGradient><linearGradient id="notemd-box" x1="0.2" y1="0" x2="0.8" y2="1"><stop offset="0" stop-color="#FF993E"/><stop offset="1" stop-color="#ED7522"/></linearGradient></defs><rect x="4" y="4" width="56" height="56" rx="13" fill="url(#notemd-bg)"/><rect x="25" y="13" width="22" height="24" rx="2.5" fill="#224463"/><rect x="17" y="18" width="24" height="20" rx="2" fill="#FFF6E8"/><path fill="url(#notemd-box)" fill-rule="evenodd" d="M14 30H50V48Q50 51 47 51H17Q14 51 14 48Z M27 36H37A2 2 0 0 1 37 40H27A2 2 0 0 1 27 36Z"/><rect x="13.5" y="29.5" width="37" height="3" rx="1" fill="#FFA452"/></svg>'
const FAVICON_DATA_URI = `data:image/svg+xml,${encodeURIComponent(LOGO_SVG.replace('width="24" height="24" ', 'xmlns="http://www.w3.org/2000/svg" ').replace(' aria-hidden="true"', ''))}`

export const PAGE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>note.md plugins</title>
<meta name="description" content="Official plugin marketplace for note.md — install plugins and see where to use each one inside the app.">
<link rel="canonical" href="https://plugins.notemd.net/">
<meta property="og:type" content="website">
<meta property="og:title" content="note.md plugins">
<meta property="og:description" content="Official plugin marketplace for note.md — install plugins and see where to use each one inside the app.">
<meta property="og:url" content="https://plugins.notemd.net/">
<meta property="og:site_name" content="note.md">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="note.md plugins">
<meta name="twitter:description" content="Official plugin marketplace for note.md — install plugins and see where to use each one inside the app.">
<link rel="icon" href="${FAVICON_DATA_URI}" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400..900;1,400..900&family=EB+Garamond:ital,wght@0,400..700;1,400..700&family=Courier+Prime:wght@400;700&display=swap" rel="stylesheet">
<style>
:root{--ink:#17181C;--paper:#FAFAF7;--amber:#F59E0B;--gray:#9CA3AF;--line:#E7E5E0;
--serif:"Playfair Display",Georgia,serif;--body:"EB Garamond",Georgia,serif;
--mono:"Courier Prime","Courier New",monospace;}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:var(--body);background:var(--paper);color:var(--ink);line-height:1.7;font-size:17.5px;-webkit-font-smoothing:antialiased}
a{color:inherit}
.wrap{max-width:960px;margin:0 auto;padding:0 28px}
nav{position:sticky;top:0;z-index:50;background:rgba(23,24,28,.9);backdrop-filter:blur(12px);border-bottom:1px solid #26282F}
.nav-in{display:flex;align-items:center;gap:24px;height:60px;color:var(--paper)}
.logo{display:flex;align-items:center;gap:10px;font-weight:700;font-size:16px;font-family:var(--mono);text-decoration:none}
.logo .dot{color:var(--amber)}
.nav-links{display:flex;gap:22px;font-size:13.5px;color:#B9BDC7;font-family:var(--mono)}
.nav-links a{text-decoration:none;border-bottom:1px dotted transparent;padding-bottom:2px}
.nav-links a:hover{color:#fff;border-bottom-color:var(--amber)}
.nav-links a.on{color:var(--amber);border-bottom-color:var(--amber)}
.lang-sw{margin-left:auto;display:flex;gap:12px;font-family:var(--mono);font-size:12px;color:#7C8290}
.lang-sw a{text-decoration:none;cursor:pointer;padding-bottom:2px;border-bottom:1px dotted transparent}
.lang-sw a:hover{color:#fff}
.lang-sw a.on{color:var(--amber);border-bottom-color:var(--amber)}
.nav-cta{font-family:var(--mono);background:var(--amber);color:var(--ink);font-weight:700;font-size:13px;padding:7px 16px;border-radius:8px;text-decoration:none}
.nav-cta:hover{filter:brightness(1.08)}
header.ph{background:var(--ink);color:var(--paper);padding:72px 0 64px}
.crumb{font-family:var(--mono);font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:var(--amber);margin-bottom:20px}
h1{font-family:var(--serif);font-size:44px;line-height:1.14;font-weight:700;margin-bottom:18px}
.lead{font-size:19px;color:#C3C7CF;font-style:italic;max-width:660px}
main{padding:52px 0 24px}
h2{font-family:var(--serif);font-size:27px;margin:0 0 14px;font-weight:700}
.install{background:#fff;border:1px solid var(--line);border-radius:14px;padding:26px 28px;margin-bottom:40px}
.install ol{margin:12px 0 0;padding-left:22px}
.install li{margin:0 0 8px;color:#33363D}
.install code{font-family:var(--mono);font-size:.9em;background:#FFF9EE;padding:1px 6px;border-radius:5px}
.plugin-group{margin:0 0 34px}
.group-title{font-family:var(--mono);font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#626874;margin:0 0 12px}
.sys-tag{display:inline-block;margin-left:8px;padding:1px 7px;border:1px solid #D7DAE0;border-radius:20px;color:#7A808C;font-size:9px;letter-spacing:.05em;vertical-align:1px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:24px 24px 22px;display:flex;flex-direction:column}
.card-top{display:flex;align-items:baseline;gap:12px;margin-bottom:10px}
.card h3{font-family:var(--serif);font-size:22px;font-weight:700}
.ai-card{border-color:#B8C8FF;box-shadow:0 8px 28px rgba(50,82,180,.08)}
.ai{font-family:var(--mono);font-size:10px;font-weight:700;letter-spacing:.08em;color:#3154B5;background:#EEF2FF;border:1px solid #D7E0FF;padding:2px 7px;border-radius:20px;white-space:nowrap}
.ver{font-family:var(--mono);font-size:12px;font-weight:700;color:var(--ink);background:var(--amber);padding:2px 9px;border-radius:20px;white-space:nowrap}
.desc{color:#33363D;font-size:16px;margin-bottom:16px;flex:1}
.entry{border-top:1px solid var(--line);padding-top:13px;font-size:15px}
.entry .lbl{font-family:var(--mono);font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--gray);display:block;margin-bottom:4px}
.entry code{font-family:var(--mono);font-size:.9em;background:#FFF9EE;padding:1px 5px;border-radius:4px}
.compat{font-family:var(--mono);font-size:12px;color:var(--gray);margin-top:11px}
.compat span{display:block}
.msg{grid-column:1/-1;text-align:center;color:var(--gray);font-style:italic;padding:40px 0}
footer{background:var(--ink);color:#7C8290;font-size:13.5px;padding:34px 0 44px;margin-top:64px}
.fbase{font-family:var(--mono);font-size:12.5px}
.fbase a{color:#B9BDC7;text-decoration:none;border-bottom:1px dotted #7C8290}
.fbase a:hover{color:#fff}
html[lang="zh"]{--serif:"Playfair Display","Songti SC","Noto Serif SC",STSong,serif;--body:"EB Garamond","Songti SC","Noto Serif SC",STSong,serif}
html[lang="zh"] .lead{font-style:normal}
@media(max-width:720px){
h1{font-size:30px}h2{font-size:22px}
.grid{grid-template-columns:1fr}
.nav-cta{display:none}
.nav-in{gap:12px;height:54px}
.nav-links{gap:14px;font-size:12.5px}
.logo{font-size:15px}
header.ph{padding:48px 0 42px}
.lead{font-size:17px}
main{padding:38px 0 16px}
.lang-sw{gap:9px;font-size:11.5px}
}
</style>
</head>
<body>
<nav><div class="wrap nav-in">
<a class="logo" href="${SITE}">${LOGO_SVG}<span>note<span class="dot">.</span>md</span></a>
<div class="nav-links">
<a href="${SITE}" data-t="nav_home">note.md</a>
<a href="/" class="on" data-t="nav_plugins">Plugins</a>
</div>
<div class="lang-sw">
<a href="?lang=en" data-lang="en">EN</a>
<a href="?lang=zh" data-lang="zh">中文</a>
</div>
<a class="nav-cta" href="${SITE}/download" data-t="nav_download">Download</a>
</div></nav>

<header class="ph"><div class="wrap">
<div class="crumb" data-t="crumb">Plugin Marketplace</div>
<h1 data-t="title">Plugins for note.md</h1>
<p class="lead" data-t="lead">Signed, capability-gated plugins that add features to note.md — export, import, chat, and more. Install from inside the app; native backends, when present, run out of process.</p>
</div></header>

<main class="wrap">
<section class="install">
<h2 data-t="install_h">How to install</h2>
<ol>
<li data-t="install_1">Open note.md and go to the <b>Plugins</b> menu → <b>Plugin Marketplace</b>.</li>
<li data-t="install_2">Find a plugin below and click <b>Install</b> — packages are minisign-signed and verified on your machine.</li>
<li data-t="install_3">Use it from the entry shown on each card. Updates appear in the same marketplace.</li>
</ol>
</section>

<h2 data-t="latest_h">Latest plugins</h2>
<div id="grid">
<div class="msg" data-t="loading">Loading plugins…</div>
</div>
</main>

<footer><div class="wrap fbase">
note<span style="color:var(--amber)">.</span>md — <a href="${SITE}">notemd.net</a> · <span data-t="foot">Official plugin marketplace</span>
</div></footer>

<script>
(function(){
var SITE='${SITE}';
var I18N={
en:{
 meta_title:'note.md plugins',meta_desc:'Official plugin marketplace for note.md — install plugins and see where to use each one inside the app.',
 nav_home:'note.md',nav_plugins:'Plugins',nav_download:'Download',
 crumb:'Plugin Marketplace',title:'Plugins for note.md',
 lead:'Signed, capability-gated plugins that add features to note.md — export, import, chat, and more. Install from inside the app; native backends, when present, run out of process.',
 install_h:'How to install',
 install_1:'Open note.md and go to the <b>Plugins</b> menu → <b>Plugin Marketplace</b>.',
 install_2:'Find a plugin below and click <b>Install</b> — packages are minisign-signed and verified on your machine.',
 install_3:'Use it from the entry shown on each card. Updates appear in the same marketplace.',
 latest_h:'Latest plugins',loading:'Loading plugins…',
 foot:'Official plugin marketplace',
 entry_lbl:'How to use',host:'Requires note.md ',platform:'Platforms: ',
 platform_all:'macOS & Windows',platform_macos:'macOS',platform_windows:'Windows',
 arch_arm64:'Apple Silicon',arch_intel:'Intel',arch_win_arm64:'ARM64',arch_win_x64:'x64',arch_win_x86:'x86',
 err:"Couldn't load plugins, please retry later.",empty:'No plugins published yet.',
 fallback:'Enable it from the Plugins menu in note.md after install.',
 group_ai:'AI',group_record:'Capture',group_reading:'Read',
 group_advance:'Advance',group_reflect:'Review',group_create:'Write',group_import_export:'Import & Export',group_experience:'Other',sync:'Sync',context_source:'Context source',system:'System Feature'
},
zh:{
 meta_title:'note.md 插件市场',meta_desc:'note.md 官方插件市场：安装插件，并查看每个插件在应用内的使用入口。',
 nav_home:'note.md 主站',nav_plugins:'插件',nav_download:'下载',
 crumb:'插件市场',title:'note.md 插件市场',
 lead:'经签名、按能力授权的插件，为 note.md 扩展导出、导入、对话等能力。全部从 App 内安装；如含原生后端，后端会在独立进程中运行。',
 install_h:'如何安装',
 install_1:'打开 note.md，进入顶部「<b>插件</b>」菜单 →「<b>插件市场</b>」。',
 install_2:'在下方找到想要的插件，点「<b>安装</b>」——安装包经 minisign 签名，在你本机校验。',
 install_3:'安装后按每张卡片标注的入口使用。更新也在同一个插件市场里。',
 latest_h:'最新插件',loading:'正在加载插件…',
 foot:'官方插件市场',
 entry_lbl:'使用入口',host:'需要 note.md ',platform:'支持平台：',
 platform_all:'macOS 与 Windows',platform_macos:'macOS',platform_windows:'Windows',
 arch_arm64:'Apple Silicon',arch_intel:'Intel',arch_win_arm64:'ARM64',arch_win_x64:'x64',arch_win_x86:'x86',
 err:'暂时无法加载插件列表，请稍后重试。',empty:'暂无已上架插件。',
 fallback:'安装后在 note.md 的「插件」菜单中启用。',
 group_ai:'AI',group_record:'捕捉',group_reading:'阅读',
 group_advance:'推进',group_reflect:'回顾',group_create:'写作',group_import_export:'数据导入导出',group_experience:'其他',sync:'同步',context_source:'上下文来源',system:'系统功能'
}};
// Per-plugin entry, from each manifest's contributes.menus.location.
// Every plugin command lands in the Plugins menu regardless of the location its
// manifest declares (src-tauri/src/lib.rs builds it that way), so these all name
// that one menu. Labels are the plugin's own localized menu text.
// (No backticks in here: this block lives inside the PAGE_HTML template string.)
var ENTRY_MAP={
 'notemd.claude-agent':{en:'<b>Plugins</b> → <b>AI</b> → Claude Agent… (also CLI <code>notemd agent</code>)',zh:'「<b>插件</b>」→「<b>AI</b>」→ Claude 智能体…（也支持 CLI <code>notemd agent</code>）'},
 'notemd.codex-agent':{en:'<b>Plugins</b> → <b>AI</b> → Codex Agent…',zh:'「<b>插件</b>」→「<b>AI</b>」→ Codex 智能体…'},
 'notemd.deepseek-agent':{en:'<b>Plugins</b> → <b>AI</b> → DeepSeek Agent…',zh:'「<b>插件</b>」→「<b>AI</b>」→ DeepSeek 智能体…'},
 'notemd.agy-agent':{en:'<b>Plugins</b> → <b>AI</b> → AGY Agent… (also CLI <code>notemd agy-agent</code>)',zh:'「<b>插件</b>」→「<b>AI</b>」→ AGY 智能体…（也支持 CLI <code>notemd agy-agent</code>）'},
 'notemd.next':{en:'<b>Plugins</b> → <b>Advance</b> → Next',zh:'「<b>插件</b>」→「<b>推进</b>」→ 下一步'},
 'notemd.idea-spark':{en:'<b>Plugins</b> → <b>Write</b> → Idea Spark',zh:'「<b>插件</b>」→「<b>写作</b>」→ 奇思妙想'},
 'notemd.sumi':{en:'<b>Plugins</b> → <b>Write</b> → Sumi Write',zh:'「<b>插件</b>」→「<b>写作</b>」→ 玄霜写作'},
 'notemd.index-viewer':{en:'Open a <code>*.index.md</code> file to view it automatically, or choose <b>Plugins → Read → View File Index</b>. Switch between cover gallery, table, grouped list and board layouts within the view.',zh:'打开 <code>*.index.md</code> 文件可自动显示，或选择「<b>插件 → 阅读 → 打开索引查看器</b>」。可在视图内切换封面画廊、多列表格、分组列表和看板。'},
 'notemd.ebook-import':{en:'<b>Plugins</b> → <b>Read</b> → Import Ebooks… (also CLI <code>notemd ebook</code>)',zh:'「<b>插件</b>」→「<b>阅读</b>」→ 导入电子书…（也支持 CLI <code>notemd ebook</code>）'},
 'notemd.roam-import':{en:'<b>Plugins</b> → <b>Capture</b> → Sync Roam Research…',zh:'「<b>插件</b>」→「<b>捕捉</b>」→ 同步 Roam Research…'},
 'notemd.pos-log':{en:'<b>Plugins</b> → <b>Capture</b> → Location Log',zh:'「<b>插件</b>」→「<b>捕捉</b>」→ 位置记录'},
 'notemd.trace-source':{en:'<b>Plugins</b> → <b>Read</b> → Trace Source',zh:'「<b>插件</b>」→「<b>阅读</b>」→ 溯源'},
 'notemd.decision-log':{en:'<b>Plugins</b> → <b>Review</b> → Decision',zh:'「<b>插件</b>」→「<b>回顾</b>」→ 决策'},
 'notemd.weekly-review':{en:'<b>Plugins</b> → <b>Review</b> → Weekly Review',zh:'「<b>插件</b>」→「<b>回顾</b>」→ 周检视'},
 'notemd.timeline':{en:'Open a Markdown file with <code>type: timeline</code> to show it automatically, or choose <strong>Plugins → Review → View Timeline</strong>. With no file open, the command asks you to choose one. Edit category rules within the view.',zh:'打开 frontmatter 中设有 <code>type: timeline</code> 的 Markdown 文件可自动显示，或选择<strong>插件 → 回顾 → 查看时间轴</strong>；没有打开文件时会要求选择文件。分类规则可在视图内设置。'},
 'notemd.md2pdf':{en:'<b>Plugins</b> → <b>Import & Export</b> → Export to PDF… (also CLI <code>notemd pdf</code>)',zh:'「<b>插件</b>」→「<b>数据导入导出</b>」→ 导出为 PDF…（也支持 CLI <code>notemd pdf</code>）'},
 'notemd.power-mode':{en:'<b>Plugins</b> → <b>Other</b> → Power Mode',zh:'「<b>插件</b>」→「<b>其他</b>」→ 狂暴模式'},
 'notemd.assistant-mail':{en:'<b>Plugins</b> → <b>Capture</b> → Assistant Mail… (also CLI <code>notemd mail-status</code>, <code>mail-sync</code> and <code>mail-query</code>)',zh:'「<b>插件</b>」→「<b>捕捉</b>」→「助理邮箱…」（也支持 CLI <code>notemd mail-status</code>、<code>mail-sync</code> 与 <code>mail-query</code>）'},
 'notemd.health-sync':{en:'<b>Plugins</b> → <b>Capture</b> → Import health data… (also CLI <code>notemd health-sync</code>)',zh:'「<b>插件</b>」→「<b>捕捉</b>」→「导入健康数据…」（也支持 CLI <code>notemd health-sync</code>）'},
 'notemd.apple-notes':{en:'<b>Plugins</b> → <b>Capture</b> → Sync Apple Notes… (also CLI <code>notemd apple-notes-sync</code>)',zh:'「<b>插件</b>」→「<b>捕捉</b>」→「同步 Apple Notes…」（也支持 CLI <code>notemd apple-notes-sync</code>）'},
 'notemd.knowledge-browser':{en:'Open a supported knowledge JSON file to view it automatically, or choose <b>Plugins → Read → Open Knowledge Browser…</b>.',zh:'打开受支持的知识 JSON 文件可自动显示，或选择「<b>插件 → 阅读 → 打开提取知识浏览器…</b>」。'},
 'notemd.meetings':{en:'<b>Plugins</b> → <b>Capture</b> → Meetings… (also CLI <code>notemd meetings-sync</code> and <code>meetings-import-hemory</code>)',zh:'「<b>插件</b>」→「<b>捕捉</b>」→「会议记录…」（也支持 CLI <code>notemd meetings-sync</code> 与 <code>meetings-import-hemory</code>）'},
 'notemd.memory':{en:'<b>Plugins</b> → <b>Review</b> → Memory',zh:'「<b>插件</b>」→「<b>回顾</b>」→「记忆」'},
 'notemd.typst-reader':{en:'Open a <code>*.typeset.md</code> file to view it automatically, or choose <b>Plugins → Read → Open Typeset Reader</b>.',zh:'打开 <code>*.typeset.md</code> 文件可自动显示，或选择「<b>插件 → 阅读 → 打开排版阅读器</b>」。'},
 'notemd.conversation-dictionary':{en:'<b>Plugins</b> → <b>AI</b> → Conversation Transcript Corrections… (also CLI <code>notemd conversation-dictionary</code>)',zh:'「<b>插件</b>」→「<b>AI</b>」→「沟通转写勘误…」（也支持 CLI <code>notemd conversation-dictionary</code>）'}
};
function pickLang(){
 var q=new URLSearchParams(location.search).get('lang');
 if(q==='zh'||q==='en')return q;
 return (navigator.language||'').toLowerCase().indexOf('zh')===0?'zh':'en';
}
var lang=pickLang();
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
function applyStatic(){
 var d=I18N[lang];
 document.documentElement.lang=lang;
 document.title=d.meta_title;
 document.querySelector('meta[name="description"]').setAttribute('content',d.meta_desc);
 document.querySelector('meta[property="og:title"]').setAttribute('content',d.meta_title);
 document.querySelector('meta[property="og:description"]').setAttribute('content',d.meta_desc);
 document.querySelector('meta[name="twitter:title"]').setAttribute('content',d.meta_title);
 document.querySelector('meta[name="twitter:description"]').setAttribute('content',d.meta_desc);
 document.querySelectorAll('[data-t]').forEach(function(el){
  var k=el.getAttribute('data-t');if(d[k]!=null)el.innerHTML=d[k];
 });
 document.querySelectorAll('.lang-sw a').forEach(function(a){
  a.classList.toggle('on',a.getAttribute('data-lang')===lang);
 });
}
function entryFor(id){
 var e=ENTRY_MAP[id];return e?e[lang]:I18N[lang].fallback;
}
var GROUP_ORDER=['ai','record','reading','create','advance','reflect','import-export','experience'];
var LEGACY_GROUPS={'other':'experience','inspiration':'create','agents':'ai','capture':'record','capture-import':'record','thinking':'reflect','thinking-review':'reflect','publish-export':'import-export','editing':'experience','editor-extensions':'experience'};
var OFFICIAL_GROUPS={'notemd.pos-log':'record','notemd.assistant-mail':'record','notemd.meetings':'record','notemd.roam-import':'record','notemd.apple-notes':'record','notemd.health-sync':'record','notemd.ebook-import':'reading','notemd.index-viewer':'reading','notemd.knowledge-browser':'reading','notemd.typst-reader':'reading','notemd.trace-source':'reading','notemd.idea-spark':'create','notemd.sumi':'create','notemd.next':'advance','notemd.claude-agent':'ai','notemd.codex-agent':'ai','notemd.deepseek-agent':'ai','notemd.agy-agent':'ai','notemd.conversation-dictionary':'ai','notemd.memory':'reflect','notemd.decision-log':'reflect','notemd.weekly-review':'reflect','notemd.timeline':'reflect','notemd.md2pdf':'import-export','notemd.power-mode':'experience'};
var AI_ROLES={'notemd.ebook-import':{en:'AI Read',zh:'AI 阅读'},'notemd.idea-spark':{en:'AI Inspire',zh:'AI 启发'},'notemd.trace-source':{en:'AI Reason',zh:'AI 推理'},'notemd.claude-agent':{en:'AI Action',zh:'AI 执行'},'notemd.codex-agent':{en:'AI Action',zh:'AI 执行'},'notemd.deepseek-agent':{en:'AI Action',zh:'AI 执行'},'notemd.agy-agent':{en:'AI Action',zh:'AI 执行'},'notemd.memory':{en:'AI Memory',zh:'AI 记忆'},'notemd.conversation-dictionary':{en:'AI Review',zh:'AI 审阅'}};
var CONTEXT_SOURCES=['notemd.apple-notes','notemd.roam-import','notemd.health-sync'];
function normalizeGroup(value,id){return OFFICIAL_GROUPS[id]||(GROUP_ORDER.indexOf(value)>=0?value:(LEGACY_GROUPS[value]||'experience'));}
function groupLabel(key){
 return I18N[lang]['group_'+key.replace(/-/g,'_')]||I18N[lang].group_experience;
}
function isSystemGroup(key){return key==='ai'||key==='import-export'||key==='experience';}
function groupPlugins(list){
 var groups={};GROUP_ORDER.forEach(function(key){groups[key]=[];});
 (list||[]).forEach(function(plugin){groups[normalizeGroup(plugin.category,plugin.id)].push(plugin);});
 return GROUP_ORDER.filter(function(key){return groups[key].length;}).map(function(key){
  return {key:key,items:groups[key]};
 });
}
function platformForArchs(archs,d){
 var values=Array.isArray(archs)?archs:[];
 if(values.indexOf('universal')>=0)return d.platform_all;
 var mac=[],win=[],other=[];
 values.forEach(function(arch){
  if(arch==='aarch64-apple-darwin')mac.push(d.arch_arm64);
  else if(arch==='x86_64-apple-darwin')mac.push(d.arch_intel);
  else if(arch==='aarch64-pc-windows-msvc')win.push(d.arch_win_arm64);
  else if(arch==='x86_64-pc-windows-msvc')win.push(d.arch_win_x64);
  else if(arch==='i686-pc-windows-msvc')win.push(d.arch_win_x86);
  else other.push(arch);
 });
 var labels=[];
 if(mac.length)labels.push(d.platform_macos+' ('+mac.join(', ')+')');
 if(win.length)labels.push(d.platform_windows+' ('+win.join(', ')+')');
 return labels.concat(other).join(' · ');
}
function renderCard(p,d){
 var platform=platformForArchs(p.archs,d);
 var compatibility=(platform||p.min_host)?'<div class="compat">'+
  (platform?'<span>'+esc(d.platform)+esc(platform)+'</span>':'')+
  (p.min_host?'<span>'+esc(d.host)+esc(p.min_host)+'</span>':'')+'</div>':'';
 var ai=AI_ROLES[p.id];
 var contextSource=CONTEXT_SOURCES.indexOf(p.id)>=0;
 var localized=p.i18n&&p.i18n[lang]||{};
 return '<div class="card'+(ai?' ai-card':'')+'">'+
  '<div class="card-top"><h3>'+esc(localized.name||p.name||p.id)+'</h3>'+
  (ai?'<span class="ai">'+esc(ai[lang])+'</span>':'')+
  (contextSource?'<span class="sys-tag">'+esc(d.sync)+' · '+esc(d.context_source)+'</span>':'')+
  (p.version?'<span class="ver">v'+esc(p.version)+'</span>':'')+'</div>'+
  '<p class="desc">'+esc(localized.description||p.description||'')+'</p>'+
  '<div class="entry"><span class="lbl">'+esc(d.entry_lbl)+'</span>'+entryFor(p.id)+compatibility+'</div>'+
  '</div>';
}
function renderPlugins(list){
 var d=I18N[lang];var grid=document.getElementById('grid');
 if(!list||!list.length){grid.innerHTML='<div class="msg">'+esc(d.empty)+'</div>';return;}
 grid.innerHTML=groupPlugins(list).map(function(group){
  return '<section class="plugin-group"><h3 class="group-title">'+esc(groupLabel(group.key))+(isSystemGroup(group.key)?'<span class="sys-tag">'+esc(d.system)+'</span>':'')+'</h3>'+
   '<div class="grid">'+group.items.map(function(p){return renderCard(p,d);}).join('')+'</div></section>';
 }).join('');
}
function cmpVer(a,b){
 a=(a||'0').split('.');b=(b||'0').split('.');
 for(var i=0;i<3;i++){var x=parseInt(a[i]||0,10),y=parseInt(b[i]||0,10);if(x!==y)return x-y;}
 return 0;
}
// The registry index lists one entry per <id>/<version>; collapse to one card
// per plugin (highest version) so multi-version plugins don't render duplicates.
function latestById(list){
 var m={},order=[];
 (list||[]).forEach(function(p){
  var id=p.id;if(!(id in m)){order.push(id);m[id]=p;}
  else if(cmpVer(p.version,m[id].version)>0)m[id]=p;
 });
 return order.map(function(id){return m[id];});
}
var CACHE=null;
function load(){
 var grid=document.getElementById('grid');
 grid.innerHTML='<div class="msg">'+esc(I18N[lang].loading)+'</div>';
 fetch('/api/index.json').then(function(r){return r.json();}).then(function(j){
  CACHE=latestById((j&&j.plugins)||[]);renderPlugins(CACHE);
 }).catch(function(){
  grid.innerHTML='<div class="msg">'+esc(I18N[lang].err)+'</div>';
 });
}
document.querySelectorAll('.lang-sw a').forEach(function(a){
 a.addEventListener('click',function(event){
  event.preventDefault();
  lang=a.getAttribute('data-lang');
  var u=new URL(location.href);u.searchParams.set('lang',lang);history.replaceState(null,'',u);
  applyStatic();if(CACHE)renderPlugins(CACHE);else load();
 });
});
applyStatic();
load();
})();
</script>
</body>
</html>`
