#include "WebUI.hpp"
#include "AI/AI.hpp"
#include "AI/ConversationNode.hpp"

#include <arpa/inet.h>
#include <cerrno>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <dirent.h>
#include <fcntl.h>
#include <map>
#include <netinet/in.h>
#include <nlohmann/json.hpp>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/statvfs.h>
#include <sys/time.h>
#include <sys/utsname.h>
#include <unistd.h>
#include <vector>

namespace
{
const size_t kMaxBody = 4u * 1024u * 1024u;

std::string lower(std::string value)
{
    for (char &c : value)
        if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
    return value;
}

std::string readSmallFile(const char* path, size_t maxBytes = 4096)
{
    FILE* fp = ::fopen(path, "rb");
    if (!fp) return std::string();
    std::string out;
    char buffer[512];
    size_t got = 0;
    while ((got = ::fread(buffer, 1, sizeof(buffer), fp)) > 0)
    {
        out.append(buffer, got);
        if (out.size() >= maxBytes) break;
    }
    ::fclose(fp);
    while (!out.empty() && (out.back() == '\0' || out.back() == '\n' || out.back() == '\r' || out.back() == ' ' || out.back() == '\t'))
        out.pop_back();
    return out;
}

std::string localIp()
{
    int fd = ::socket(AF_INET, SOCK_DGRAM, 0);
    if (fd >= 0)
    {
        sockaddr_in target{};
        target.sin_family = AF_INET;
        target.sin_port = htons(80);
        ::inet_pton(AF_INET, "8.8.8.8", &target.sin_addr);
        if (::connect(fd, reinterpret_cast<sockaddr*>(&target), sizeof(target)) == 0)
        {
            sockaddr_in local{};
            socklen_t len = sizeof(local);
            if (::getsockname(fd, reinterpret_cast<sockaddr*>(&local), &len) == 0)
            {
                char buffer[64];
                if (::inet_ntop(AF_INET, &local.sin_addr, buffer, sizeof(buffer)))
                {
                    ::close(fd);
                    return buffer;
                }
            }
        }
        ::close(fd);
    }
    return "127.0.0.1";
}

void writeAll(int fd, const char* data, size_t size)
{
    size_t offset = 0;
    while (offset < size)
    {
        ssize_t sent = ::send(fd, data + offset, size - offset, MSG_NOSIGNAL);
        if (sent <= 0)
        {
            if (errno == EINTR) continue;
            break;
        }
        offset += static_cast<size_t>(sent);
    }
}

std::string jsonString(const nlohmann::json& obj, const char* key, const std::string& fallback = "")
{
    if (!obj.is_object() || !obj.contains(key)) return fallback;
    const auto& value = obj[key];
    return value.is_string() ? value.get<std::string>() : fallback;
}

nlohmann::json deviceJson()
{
    nlohmann::json out = nlohmann::json::object();
    std::string model = readSmallFile("/proc/device-tree/model");
    if (model.empty()) model = readSmallFile("/sys/firmware/devicetree/base/model");
    if (model.empty()) model = "A6P";
    out["model"] = model;

    struct utsname uts{};
    std::string system = "Linux";
    if (::uname(&uts) == 0)
    {
        system = std::string(uts.sysname) + " " + uts.release;
    }
    out["system"] = system;

    long long memTotal = 0, memAvail = 0, memFree = 0;
    FILE* mem = ::fopen("/proc/meminfo", "r");
    if (mem)
    {
        char line[256];
        while (::fgets(line, sizeof(line), mem))
        {
            long long value = 0;
            if (::sscanf(line, "MemTotal: %lld kB", &value) == 1) memTotal = value;
            else if (::sscanf(line, "MemAvailable: %lld kB", &value) == 1) memAvail = value;
            else if (::sscanf(line, "MemFree: %lld kB", &value) == 1) memFree = value;
        }
        ::fclose(mem);
    }
    out["memoryTotalMb"] = static_cast<int>(memTotal / 1024);
    out["memoryFreeMb"] = static_cast<int>((memAvail > 0 ? memAvail : memFree) / 1024);

    struct statvfs vfs{};
    if (::statvfs("/userdisk", &vfs) == 0)
    {
        unsigned long long total = static_cast<unsigned long long>(vfs.f_blocks) * vfs.f_frsize;
        unsigned long long freeBytes = static_cast<unsigned long long>(vfs.f_bavail) * vfs.f_frsize;
        out["storageTotalMb"] = static_cast<long long>(total / 1024 / 1024);
        out["storageFreeMb"] = static_cast<long long>(freeBytes / 1024 / 1024);
    }
    else
    {
        out["storageTotalMb"] = 0;
        out["storageFreeMb"] = 0;
    }

    int battery = 0;
    std::string bat = readSmallFile("/sys/class/power_supply/battery/capacity");
    if (bat.empty()) bat = readSmallFile("/sys/class/power_supply/BAT0/capacity");
    if (!bat.empty()) battery = std::atoi(bat.c_str());
    out["battery"] = battery;

    double uptime = 0;
    FILE* up = ::fopen("/proc/uptime", "r");
    if (up)
    {
        if (::fscanf(up, "%lf", &uptime) != 1) uptime = 0;
        ::fclose(up);
    }
    out["uptimeSeconds"] = static_cast<long long>(uptime);
    out["ip"] = localIp();
    return out;
}

nlohmann::json nodeJson(const ConversationNode& node)
{
    nlohmann::json obj = {
        {"id", node.id},
        {"role", static_cast<int>(node.role)},
        {"stopReason", static_cast<int>(node.stopReason)},
        {"content", node.content},
        {"parentId", node.parentId},
        {"childIds", node.childIds},
        {"timestamp", node.timestamp},
    };
    return obj;
}

nlohmann::json stateJson()
{
    AI* ai = getSharedAI();
    nlohmann::json out = nlohmann::json::object();
    out["conversationId"] = ai->getConversationId();
    out["currentNodeId"] = ai->getCurrentNodeId();
    out["rootNodeId"] = ai->getRootNodeId();
    nlohmann::json path = nlohmann::json::array();
    for (const auto& node : ai->getCurrentPath()) path.push_back(nodeJson(node));
    out["path"] = path;
    nlohmann::json tree = nlohmann::json::array();
    for (const auto& node : ai->getConversationTree()) tree.push_back(nodeJson(node));
    out["tree"] = tree;
    return out;
}

nlohmann::json settingsJson()
{
    AI* ai = getSharedAI();
    SettingsResponse s = ai->getSettings();
    return nlohmann::json{
        {"apiKey", s.apiKey},
        {"baseUrl", s.baseUrl},
        {"modelName", s.modelName},
        {"maxTokens", s.maxTokens},
        {"temperature", s.temperature},
        {"topP", s.topP},
        {"systemPrompt", s.systemPrompt},
    };
}

nlohmann::json conversationsJson()
{
    AI* ai = getSharedAI();
    nlohmann::json arr = nlohmann::json::array();
    for (const auto& conv : ai->getConversationList())
    {
        arr.push_back({
            {"id", conv.id},
            {"title", conv.title},
            {"createdAt", conv.createdAt},
            {"updatedAt", conv.updatedAt},
        });
    }
    return arr;
}

struct Request
{
    std::string method;
    std::string path;
    std::string query;
    std::map<std::string, std::string> headers;
    std::string body;

    std::string header(const std::string& name) const
    {
        auto it = headers.find(lower(name));
        return it == headers.end() ? std::string() : it->second;
    }
};

bool readRequest(int fd, Request& req)
{
    std::string raw;
    char buffer[8192];
    size_t headerEnd = std::string::npos;
    while (raw.size() < 64 * 1024)
    {
        ssize_t got = ::recv(fd, buffer, sizeof(buffer), 0);
        if (got <= 0) return false;
        raw.append(buffer, static_cast<size_t>(got));
        headerEnd = raw.find("\r\n\r\n");
        if (headerEnd != std::string::npos) break;
    }
    if (headerEnd == std::string::npos) return false;

    std::string head = raw.substr(0, headerEnd);
    std::string rest = raw.substr(headerEnd + 4);
    size_t lineEnd = head.find("\r\n");
    std::string first = head.substr(0, lineEnd);
    size_t sp1 = first.find(' ');
    size_t sp2 = first.find(' ', sp1 == std::string::npos ? 0 : sp1 + 1);
    if (sp1 == std::string::npos || sp2 == std::string::npos) return false;
    req.method = first.substr(0, sp1);
    std::string target = first.substr(sp1 + 1, sp2 - sp1 - 1);
    size_t q = target.find('?');
    req.path = q == std::string::npos ? target : target.substr(0, q);
    req.query = q == std::string::npos ? "" : target.substr(q + 1);

    size_t pos = lineEnd == std::string::npos ? head.size() : lineEnd + 2;
    while (pos < head.size())
    {
        size_t end = head.find("\r\n", pos);
        if (end == std::string::npos) end = head.size();
        std::string line = head.substr(pos, end - pos);
        size_t colon = line.find(':');
        if (colon != std::string::npos)
        {
            std::string name = lower(line.substr(0, colon));
            std::string value = line.substr(colon + 1);
            while (!value.empty() && (value.front() == ' ' || value.front() == '\t')) value.erase(value.begin());
            while (!value.empty() && (value.back() == ' ' || value.back() == '\r')) value.pop_back();
            req.headers[name] = value;
        }
        pos = end + 2;
    }

    size_t length = 0;
    std::string cl = req.header("content-length");
    if (!cl.empty()) length = static_cast<size_t>(::strtoull(cl.c_str(), nullptr, 10));
    if (length > kMaxBody) return false;
    req.body = rest;
    while (req.body.size() < length)
    {
        ssize_t got = ::recv(fd, buffer, sizeof(buffer), 0);
        if (got <= 0) break;
        req.body.append(buffer, static_cast<size_t>(got));
    }
    if (req.body.size() > length) req.body.resize(length);
    return true;
}

const char* kWebUiHtml = R"WEBUI(<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<title>Pentool WebUI</title>
<style>
:root{--bg:#080910;--panel:#12141f;--panel2:#171a29;--line:#242842;--text:#eef0ff;--muted:#858cae;--accent:#5b6cff;--accent2:#7d8bff;--green:#57d695;--red:#ff7b86;--amber:#f5c542}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;background:radial-gradient(1200px 600px at 80% -10%,#1b1f45 0%,var(--bg) 55%);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;font-size:14px}
button,input,textarea,select{font-family:inherit}
button{cursor:pointer}
.app{height:100%;display:flex;flex-direction:column;max-width:1180px;margin:0 auto}
header{height:58px;padding:0 16px;display:flex;align-items:center;gap:12px;border-bottom:1px solid var(--line);background:rgba(10,11,18,.86);backdrop-filter:blur(14px);flex:0 0 auto}
.brand{display:flex;align-items:center;gap:9px;font-weight:700;font-size:16px;letter-spacing:.4px}
.logo{width:30px;height:30px;border-radius:9px;background:linear-gradient(135deg,#5b6cff,#9d6bff);display:flex;align-items:center;justify-content:center;font-size:15px}
.ver{font-size:11px;color:var(--muted);padding:2px 7px;border-radius:99px;background:#1a1d30;border:1px solid var(--line)}
.spacer{flex:1}
.tabs{display:flex;gap:4px;background:#141726;border:1px solid var(--line);border-radius:11px;padding:3px}
.tab{height:30px;padding:0 12px;border:0;border-radius:8px;background:transparent;color:var(--muted);font-size:12px;font-weight:600}
.tab.on{background:var(--accent);color:#fff}
.toggle{height:34px;padding:0 13px;border:1px solid var(--line);border-radius:10px;background:#171a29;color:#cfd5ff;font-size:12px;font-weight:600}
.toggle:hover{border-color:#3c4370}
main{flex:1;min-height:0;display:flex}
.view{display:none;flex:1;min-height:0;width:100%}
.view.on{display:flex}
/* chat */
.chat-wrap{flex:1;display:flex;min-height:0;width:100%}
.sidebar{width:260px;flex:0 0 auto;border-right:1px solid var(--line);background:rgba(14,16,26,.72);display:flex;flex-direction:column;min-height:0}
.side-head{padding:12px;display:flex;gap:8px}
.btn{height:34px;padding:0 12px;border:0;border-radius:10px;background:var(--accent);color:#fff;font-size:12px;font-weight:700}
.btn:hover{background:var(--accent2)}
.btn.ghost{background:#20243a;color:#cfd5ff}
.btn.danger{background:#3a1e25;color:#ff8f98}
.btn.sm{height:28px;padding:0 9px;border-radius:8px;font-size:11px}
.conv-list{flex:1;overflow:auto;padding:0 8px 10px}
.conv{padding:9px 10px;border-radius:10px;margin-bottom:4px;border:1px solid transparent;display:flex;align-items:center;gap:6px}
.conv:hover{background:#191d30}
.conv.on{background:#1c2140;border-color:#39427c}
.conv-main{flex:1;min-width:0}
.conv-title{font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.conv-time{font-size:10px;color:var(--muted);margin-top:2px}
.icon-btn{width:24px;height:24px;border:0;border-radius:7px;background:transparent;color:var(--muted);font-size:12px;display:flex;align-items:center;justify-content:center}
.icon-btn:hover{background:#262b46;color:#fff}
.chat-main{flex:1;min-width:0;display:flex;flex-direction:column;min-height:0}
.chat-top{height:42px;padding:0 14px;display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--line);flex:0 0 auto}
.chat-title{font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pill{font-size:10px;padding:2px 8px;border-radius:99px;background:#1b1f33;color:#aeb6e0;border:1px solid var(--line)}
.messages{flex:1;overflow:auto;padding:16px;display:flex;flex-direction:column;gap:10px}
.msg{max-width:78%;display:flex;flex-direction:column;gap:4px}
.msg.user{align-self:flex-end;align-items:flex-end}
.msg.assistant{align-self:flex-start;align-items:flex-start}
.msg.sys{align-self:center;align-items:center}
.bubble{padding:10px 13px;border-radius:15px;line-height:1.6;font-size:13.5px;white-space:pre-wrap;word-break:break-word}
.msg.user .bubble{background:linear-gradient(135deg,#4f5fe0,#6b5bff);color:#fff;border-bottom-right-radius:5px}
.msg.assistant .bubble{background:#171a29;border:1px solid var(--line);border-bottom-left-radius:5px}
.msg.sys .bubble{background:#141725;color:var(--muted);font-size:11px;padding:4px 10px;border-radius:99px}
.msg-role{font-size:10px;color:var(--muted);padding:0 3px}
.composer{border-top:1px solid var(--line);padding:10px 12px;display:flex;gap:8px;align-items:flex-end;background:rgba(10,11,18,.85);flex:0 0 auto}
.composer textarea{flex:1;min-height:40px;max-height:120px;resize:none;border:1px solid var(--line);border-radius:12px;background:#141726;color:var(--text);padding:10px 12px;font-size:13.5px;outline:none;line-height:1.45}
.composer textarea:focus{border-color:#4a56a8}
.composer .btn{height:40px;border-radius:12px;padding:0 16px}
.empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;color:var(--muted);gap:8px;text-align:center;padding:30px}
.empty .big{font-size:32px;opacity:.7}
/* settings */
.page{flex:1;overflow:auto;padding:18px;max-width:860px;margin:0 auto;width:100%}
.page h2{font-size:15px;margin:0 0 12px}
.card{background:rgba(21,23,38,.9);border:1px solid var(--line);border-radius:16px;padding:16px;margin-bottom:14px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.field{display:flex;flex-direction:column;gap:5px;min-width:0}
.field.full{grid-column:1/-1}
label{font-size:11px;color:var(--muted);font-weight:600;letter-spacing:.2px}
input[type=text],input[type=password],input[type=number],textarea,select{width:100%;border:1px solid var(--line);border-radius:10px;background:#0f1120;color:var(--text);padding:9px 11px;font-size:13px;outline:none}
input:focus,textarea:focus,select:focus{border-color:#4a56a8}
textarea{min-height:80px;resize:vertical;line-height:1.5}
.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.row input{flex:1;min-width:140px}
.hint{font-size:11px;color:var(--muted);margin-top:6px;line-height:1.5}
.status{font-size:12px;color:var(--green);margin-left:4px}
.status.err{color:var(--red)}
/* device */
.cards{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}
.stat{background:rgba(21,23,38,.9);border:1px solid var(--line);border-radius:16px;padding:15px}
.stat .k{font-size:11px;color:var(--muted);margin-bottom:6px}
.stat .v{font-size:20px;font-weight:700;letter-spacing:.2px}
.stat .sub{font-size:11px;color:var(--muted);margin-top:4px}
.bar{height:6px;border-radius:3px;background:#222741;overflow:hidden;margin-top:10px}
.bar i{display:block;height:100%;border-radius:3px;background:linear-gradient(90deg,#57d695,#5b6cff)}
.stat.wide{grid-column:1/-1}
.badge{display:inline-flex;align-items:center;gap:6px;font-size:11px;padding:4px 9px;border-radius:99px;background:#15271f;color:#9ff0c8;border:1px solid #23483a}
.dot{width:6px;height:6px;border-radius:50%;background:var(--green)}
@media(max-width:760px){
  header{padding:0 10px;gap:8px}.ver{display:none}
  .tabs .tab{padding:0 9px}
  .sidebar{position:absolute;z-index:20;left:0;top:58px;bottom:0;transform:translateX(-105%);transition:.2s;box-shadow:12px 0 40px rgba(0,0,0,.5)}
  .sidebar.open{transform:none}
  .chat-wrap{position:relative}
  .messages{padding:12px}.msg{max-width:90%}
  .grid,.cards{grid-template-columns:1fr}
  .page{padding:12px}
}
</style>
</head>
<body>
<div class="app">
  <header>
    <div class="brand"><div class="logo">P</div><span>Pentool WebUI</span><span class="ver" id="ver">v--</span></div>
    <div class="spacer"></div>
    <div class="tabs">
      <button class="tab on" id="tab-chat" onclick="setView('chat')">AI 助手</button>
      <button class="tab" id="tab-settings" onclick="setView('settings')">设置</button>
      <button class="tab" id="tab-device" onclick="setView('device')">设备</button>
    </div>
    <button class="toggle" id="toggleBtn" onclick="toggleView()">设备信息</button>
  </header>
  <main>
    <section class="view on" id="view-chat">
      <div class="chat-wrap">
        <aside class="sidebar" id="sidebar">
          <div class="side-head">
            <button class="btn" style="flex:1" onclick="newConversation()">＋ 新对话</button>
            <button class="btn ghost" onclick="loadConversations()">刷新</button>
          </div>
          <div class="conv-list" id="convList"></div>
        </aside>
        <div class="chat-main">
          <div class="chat-top">
            <button class="icon-btn" onclick="toggleSidebar()" id="menuBtn" style="display:none">☰</button>
            <div class="chat-title" id="chatTitle">AI 助手</div>
            <span class="pill" id="modelPill">模型</span>
            <div class="spacer"></div>
            <span class="badge"><span class="dot"></span>已连接设备</span>
          </div>
          <div class="messages" id="messages"></div>
          <div class="composer">
            <textarea id="input" placeholder="输入消息，Enter 发送，Shift+Enter 换行" onkeydown="onInputKey(event)"></textarea>
            <button class="btn" id="sendBtn" onclick="sendMessage()">发送</button>
          </div>
        </div>
      </div>
    </section>

    <section class="view" id="view-settings">
      <div class="page">
        <h2>AI 接口配置</h2>
        <div class="card">
          <div class="grid">
            <div class="field full"><label>API 密钥</label><input type="password" id="apiKey" placeholder="sk-..."></div>
            <div class="field full"><label>基础 URL</label><input type="text" id="baseUrl" placeholder="https://api.deepseek.com/"></div>
            <div class="field"><label>模型名称</label><input type="text" id="modelName" placeholder="deepseek-chat" list="modelList"><datalist id="modelList"></datalist></div>
            <div class="field"><label>模型列表</label><div class="row"><select id="modelSelect" onchange="pickModel()"><option value="">点击右侧获取模型</option></select><button class="btn ghost sm" onclick="fetchModels()">获取模型</button></div></div>
            <div class="field full"><div class="hint" id="modelHint">保存 API 配置后可获取模型列表与账户余额。</div></div>
          </div>
        </div>
        <h2>模型参数</h2>
        <div class="card">
          <div class="grid">
            <div class="field"><label>最大 Token 数</label><input type="number" id="maxTokens" min="1" max="32768" placeholder="1000"></div>
            <div class="field"><label>温度 (0 - 2)</label><input type="number" id="temperature" step="0.1" min="0" max="2" placeholder="0.7"></div>
            <div class="field"><label>Top-P (0 - 1)</label><input type="number" id="topP" step="0.05" min="0" max="1" placeholder="1.0"></div>
            <div class="field full"><label>系统提示词</label><textarea id="systemPrompt" placeholder="你是 Pentool 助手…"></textarea></div>
          </div>
          <div class="row" style="margin-top:14px">
            <button class="btn" onclick="saveSettings()">保存设置</button>
            <button class="btn ghost" onclick="loadSettings()">重新读取</button>
            <span class="status" id="saveStatus"></span>
          </div>
        </div>
      </div>
    </section>

    <section class="view" id="view-device">
      <div class="page">
        <div class="row" style="margin-bottom:12px">
          <h2 style="margin:0;flex:1">设备信息</h2>
          <button class="btn ghost sm" onclick="loadDevice()">刷新</button>
        </div>
        <div class="cards" id="deviceCards"></div>
      </div>
    </section>
  </main>
</div>
<script>
let view='chat', state=null, conversations=[], sending=false, currentSettings={};
const $=id=>document.getElementById(id);
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function fmtSize(mb){if(!mb||mb<=0)return '--';if(mb>=1024)return (mb/1024).toFixed(1)+' GB';return mb+' MB'}
function fmtTime(ts){if(!ts)return '';const d=new Date(ts>1e12?ts:ts*1000);if(isNaN(d))return '';const p=n=>String(n).padStart(2,'0');return p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes())}
function fmtUptime(s){s=Number(s)||0;const h=Math.floor(s/3600),m=Math.floor(s%3600/60);if(h>=24)return Math.floor(h/24)+' 天 '+h%24+' 小时';return h+' 小时 '+m+' 分'}
async function api(path,opts){const r=await fetch(path,opts);const t=await r.text();try{return JSON.parse(t)}catch(e){return {ok:false,error:t||'响应解析失败'}}}
async function post(path,body){return api(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body||{})})}
function setView(v){
  view=v;
  ['chat','settings','device'].forEach(k=>{
    $('tab-'+k).className='tab'+(k===v?' on':'');
    $('view-'+k).className='view'+(k===v?' on':'');
  });
  $('toggleBtn').textContent=v==='chat'?'设备信息':'返回对话';
  if(v==='settings')loadSettings();
  if(v==='device')loadDevice();
  if(v==='chat')setTimeout(scrollBottom,50);
}
function toggleView(){setView(view==='chat'?'device':'chat')}
function toggleSidebar(){$('sidebar').classList.toggle('open')}
function updateMenu(){ $('menuBtn').style.display=window.innerWidth<=760?'flex':'none'; }
window.addEventListener('resize',updateMenu);
function scrollBottom(){const m=$('messages');m.scrollTop=m.scrollHeight}
function renderMessages(){
  const box=$('messages');
  const path=(state&&state.path)||[];
  const visible=path.filter(n=>n.role!==2);
  if(!visible.length){
    box.innerHTML='<div class="empty"><div class="big">✦</div><div>开始和 Pentool AI 对话吧</div><div style="font-size:11px">网页里的对话会实时保存到笔上</div></div>';
    return;
  }
  box.innerHTML=visible.map(n=>{
    const cls=n.role===0?'user':(n.role===1?'assistant':'sys');
    const role=n.role===0?'你':(n.role===1?'AI':'系统');
    return '<div class="msg '+cls+'"><div class="msg-role">'+role+'</div><div class="bubble">'+esc(n.content||'')+'</div></div>';
  }).join('');
  scrollBottom();
}
function renderConversations(){
  const box=$('convList');
  if(!conversations.length){box.innerHTML='<div style="padding:14px;color:#858cae;font-size:12px">还没有对话</div>';return}
  const cur=state&&state.conversationId;
  box.innerHTML=conversations.map(c=>{
    return '<div class="conv'+(c.id===cur?' on':'')+'" onclick="loadConversation(\''+esc(c.id)+'\')">'+
      '<div class="conv-main"><div class="conv-title">'+esc(c.title||'未命名对话')+'</div><div class="conv-time">'+fmtTime(c.updatedAt)+'</div></div>'+
      '<button class="icon-btn" title="重命名" onclick="event.stopPropagation();renameConversation(\''+esc(c.id)+'\')">✎</button>'+
      '<button class="icon-btn" title="删除" onclick="event.stopPropagation();deleteConversation(\''+esc(c.id)+'\')">✕</button></div>';
  }).join('');
}
async function loadConversations(){
  const list=await api('/api/ai/conversations');
  if(Array.isArray(list)){conversations=list;renderConversations();}
}
async function loadState(){
  const s=await api('/api/ai/state');
  if(s&&s.path){state=s;renderMessages();renderConversations();}
}
async function loadConversation(id){
  const r=await post('/api/ai/conversations/load',{id});
  if(r.ok){await loadState();toggleSidebar();}else alert(r.error||'加载失败');
}
async function newConversation(){
  const r=await post('/api/ai/conversations/create',{title:'新对话'});
  if(r.ok){await loadState();await loadConversations();toggleSidebar();}else alert(r.error||'创建失败');
}
async function renameConversation(id){
  const c=conversations.find(x=>x.id===id);if(!c)return;
  const title=prompt('对话标题：',c.title||'');if(title==null)return;
  const t=title.trim();if(!t)return;
  const r=await post('/api/ai/conversations/rename',{id,title:t});
  if(r.ok)await loadConversations();
}
async function deleteConversation(id){
  if(!confirm('确定删除这个对话？'))return;
  const r=await post('/api/ai/conversations/delete',{id});
  if(r.ok){await loadState();await loadConversations();}
}
function onInputKey(e){
  if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendMessage();}
}
async function sendMessage(){
  if(sending)return;
  const input=$('input');const text=input.value.trim();if(!text)return;
  sending=true;input.value='';input.disabled=true;$('sendBtn').disabled=true;$('sendBtn').textContent='思考中…';
  const box=$('messages');
  box.insertAdjacentHTML('beforeend','<div class="msg user"><div class="msg-role">你</div><div class="bubble">'+esc(text)+'</div></div><div class="msg assistant" id="pending"><div class="msg-role">AI</div><div class="bubble">正在思考…</div></div>');
  scrollBottom();
  try{
    const r=await post('/api/ai/chat',{message:text});
    if(r.ok&&r.state){state=r.state;renderMessages();await loadConversations();}
    else{const p=$('pending');if(p)p.remove();box.insertAdjacentHTML('beforeend','<div class="msg sys"><div class="bubble">'+esc(r.error||'发送失败')+'</div></div>');scrollBottom();}
  }catch(e){
    const p=$('pending');if(p)p.remove();
    box.insertAdjacentHTML('beforeend','<div class="msg sys"><div class="bubble">网络错误：'+esc(e)+'</div></div>');
  }finally{
    sending=false;input.disabled=false;$('sendBtn').disabled=false;$('sendBtn').textContent='发送';input.focus();
  }
}
async function loadSettings(){
  const s=await api('/api/ai/settings');if(!s||s.ok===false)return;
  currentSettings=s;
  $('apiKey').value=s.apiKey||'';$('baseUrl').value=s.baseUrl||'';$('modelName').value=s.modelName||'';
  $('maxTokens').value=String(s.maxTokens==null?1000:s.maxTokens);
  $('temperature').value=String(s.temperature==null?0.7:s.temperature);
  $('topP').value=String(s.topP==null?1.0:s.topP);
  $('systemPrompt').value=s.systemPrompt||'';
  $('modelPill').textContent=s.modelName||'模型';
}
async function saveSettings(){
  const body={apiKey:$('apiKey').value.trim(),baseUrl:$('baseUrl').value.trim(),modelName:$('modelName').value.trim(),
    maxTokens:Number($('maxTokens').value)||1000,temperature:Number($('temperature').value),
    topP:Number($('topP').value),systemPrompt:$('systemPrompt').value};
  if(!Number.isFinite(body.temperature))body.temperature=0.7;
  if(!Number.isFinite(body.topP))body.topP=1.0;
  const r=await post('/api/ai/settings',body);
  const st=$('saveStatus');
  if(r.ok){st.textContent='已保存，设备端立即生效';st.className='status';currentSettings=body;$('modelPill').textContent=body.modelName||'模型';}
  else{st.textContent='保存失败：'+(r.error||'未知错误');st.className='status err';}
}
async function fetchModels(){
  const hint=$('modelHint');hint.textContent='正在获取模型列表…';hint.className='hint';
  const r=await post('/api/ai/models',{});
  if(r.ok&&Array.isArray(r.models)){
    const sel=$('modelSelect');const dl=$('modelList');
    sel.innerHTML='<option value="">选择模型（'+r.models.length+'）</option>'+r.models.map(m=>'<option value="'+esc(m)+'">'+esc(m)+'</option>').join('');
    dl.innerHTML=r.models.map(m=>'<option value="'+esc(m)+'">').join('');
    let msg='已获取 '+r.models.length+' 个模型';
    if(typeof r.balance==='number')msg+=' · 余额 '+r.balance.toFixed(2);
    hint.textContent=msg;hint.className='hint';
  }else{
    hint.textContent='获取失败：'+(r.error||'请检查 API 密钥与基础 URL');hint.className='hint';hint.style.color='#ff7b86';
    setTimeout(()=>hint.style.color='',2500);
  }
}
function pickModel(){$('modelName').value=$('modelSelect').value||$('modelName').value}
async function loadDevice(){
  const d=await api('/api/device');
  if(!d||d.ok===false)return;
  const memPct=d.memoryTotalMb>0?Math.max(0,Math.min(100,(d.memoryTotalMb-d.memoryFreeMb)/d.memoryTotalMb*100)):0;
  const stoPct=d.storageTotalMb>0?Math.max(0,Math.min(100,(d.storageTotalMb-d.storageFreeMb)/d.storageTotalMb*100)):0;
  const cards=[
    ['设备型号',esc(d.model||'A6P'),'Pentool 设备'],
    ['系统版本',esc(d.system||'--'),'Linux'],
    ['电量',(d.battery||0)+'%','当前电池电量'],
    ['运行内存',fmtSize(d.memoryFreeMb)+' 可用','共 '+fmtSize(d.memoryTotalMb),memPct],
    ['存储空间',fmtSize(d.storageFreeMb)+' 可用','共 '+fmtSize(d.storageTotalMb),stoPct],
    ['局域网 IP',esc(d.ip||'--'),'WebUI 端口 '+d.port],
    ['运行时间',fmtUptime(d.uptimeSeconds),'设备已运行'],
    ['应用版本','v'+esc(d.version||'--'),'Pentool WebUI']
  ];
  $('deviceCards').innerHTML=cards.map(c=>{
    let html='<div class="stat'+(c[3]!==undefined?'':'')+'"><div class="k">'+c[0]+'</div><div class="v">'+c[1]+'</div><div class="sub">'+c[2]+'</div>';
    if(c[3]!==undefined)html+='<div class="bar"><i style="width:'+c[3].toFixed(1)+'%"></i></div>';
    html+='</div>';return html;
  }).join('');
}
async function init(){
  updateMenu();
  const st=await api('/api/status');
  if(st&&st.ok!==false){
    $('ver').textContent='v'+(st.version||'--');
    $('modelPill').textContent=st.model||'模型';
    document.title='Pentool WebUI v'+(st.version||'');
  }
  await loadConversations();await loadState();
  $('input').focus();
}
init();
</script>
</body>
</html>)WEBUI";
} // namespace

WebUIServer::WebUIServer() {}
WebUIServer::~WebUIServer() { stop(); }

bool WebUIServer::running() const { return active.load(); }
int WebUIServer::port() const
{
    std::lock_guard<std::mutex> lock(mutex);
    return boundPort;
}
std::string WebUIServer::url() const
{
    std::lock_guard<std::mutex> lock(mutex);
    return webUrl;
}

bool WebUIServer::start(int port, const std::string& version, int& actualPort, std::string& url, std::string& error)
{
    if (active.load())
    {
        std::lock_guard<std::mutex> lock(mutex);
        actualPort = boundPort;
        url = webUrl;
        return true;
    }

    int base = port > 0 ? port : 7890;
    if (base < 1024) base = 7890;
    int fd = -1;
    int chosen = 0;
    for (int offset = 0; offset < 10; ++offset)
    {
        int candidate = base + offset;
        fd = ::socket(AF_INET, SOCK_STREAM, 0);
        if (fd < 0) break;
        int reuse = 1;
        ::setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &reuse, sizeof(reuse));
        sockaddr_in address{};
        address.sin_family = AF_INET;
        address.sin_addr.s_addr = htonl(INADDR_ANY);
        address.sin_port = htons(static_cast<uint16_t>(candidate));
        if (::bind(fd, reinterpret_cast<sockaddr*>(&address), sizeof(address)) == 0 &&
            ::listen(fd, 16) == 0)
        {
            chosen = candidate;
            break;
        }
        ::close(fd);
        fd = -1;
    }
    if (fd < 0)
    {
        error = "端口被占用，无法启动 WebUI";
        return false;
    }

    {
        std::lock_guard<std::mutex> lock(mutex);
        boundPort = chosen;
        appVersion = version;
        webUrl = "http://" + localIp() + ":" + std::to_string(chosen);
        error.clear();
    }
    listenFd = fd;
    active = true;
    worker = std::thread([this]() { loop(); });
    actualPort = chosen;
    url = this->url();
    return true;
}

void WebUIServer::stop()
{
    if (!active.exchange(false)) return;
    int fd = listenFd.exchange(-1);
    if (fd >= 0)
    {
        ::shutdown(fd, SHUT_RDWR);
        ::close(fd);
    }
    if (worker.joinable()) worker.join();
}

void WebUIServer::loop()
{
    while (active.load())
    {
        int fd = listenFd.load();
        if (fd < 0) break;
        sockaddr_in address{};
        socklen_t length = sizeof(address);
        int client = ::accept(fd, reinterpret_cast<sockaddr*>(&address), &length);
        if (client < 0)
        {
            if (errno == EINTR) continue;
            if (!active.load()) break;
            ::usleep(50 * 1000);
            continue;
        }
        std::thread([this, client]() {
            timeval rcv{};
            rcv.tv_sec = 30;
            rcv.tv_usec = 0;
            timeval snd{};
            snd.tv_sec = 600;
            snd.tv_usec = 0;
            ::setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &rcv, sizeof(rcv));
            ::setsockopt(client, SOL_SOCKET, SO_SNDTIMEO, &snd, sizeof(snd));
            handleClient(client);
            ::close(client);
        }).detach();
    }
}

void WebUIServer::respond(int fd, int code, const std::string& status, const std::string& type,
                          const std::string& body, bool cors)
{
    std::string head = "HTTP/1.1 " + std::to_string(code) + " " + status + "\r\n";
    head += "Content-Type: " + type + "\r\n";
    head += "Content-Length: " + std::to_string(body.size()) + "\r\n";
    head += "Cache-Control: no-store\r\nConnection: close\r\n";
    if (cors) head += "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: Content-Type\r\nAccess-Control-Allow-Methods: GET,POST,OPTIONS\r\n";
    head += "\r\n";
    writeAll(fd, head.data(), head.size());
    if (!body.empty()) writeAll(fd, body.data(), body.size());
}

void WebUIServer::respondJson(int fd, const std::string& body, int code)
{
    respond(fd, code, code == 200 ? "OK" : (code == 400 ? "Bad Request" : "Error"),
            "application/json; charset=utf-8", body);
}

void WebUIServer::handleClient(int fd)
{
    Request req;
    if (!readRequest(fd, req)) return;
    if (req.method == "OPTIONS")
    {
        respond(fd, 204, "No Content", "text/plain", "");
        return;
    }
    if (req.method == "GET" && (req.path == "/" || req.path == "/index.html"))
    {
        respond(fd, 200, "OK", "text/html; charset=utf-8", kWebUiHtml);
        return;
    }
    if (req.path.rfind("/api/", 0) == 0)
    {
        handleApi(fd, req.method, req.path, req.body);
        return;
    }
    respond(fd, 404, "Not Found", "text/plain; charset=utf-8", "Not Found");
}

void WebUIServer::handleApi(int fd, const std::string& method, const std::string& path, const std::string& body)
{
    try
    {
        nlohmann::json input = nlohmann::json::object();
        if (!body.empty())
        {
            try { input = nlohmann::json::parse(body); } catch (...) { input = nlohmann::json::object(); }
        }

        if (path == "/api/status" && method == "GET")
        {
            nlohmann::json out;
            out["ok"] = true;
            out["version"] = appVersion;
            out["model"] = settingsJson().value("modelName", "deepseek-chat");
            out["device"] = deviceJson();
            out["port"] = port();
            out["url"] = url();
            out["conversationId"] = getSharedAI()->getConversationId();
            respondJson(fd, out.dump());
            return;
        }
        if (path == "/api/device" && method == "GET")
        {
            nlohmann::json out = deviceJson();
            out["ok"] = true;
            out["version"] = appVersion;
            out["port"] = port();
            respondJson(fd, out.dump());
            return;
        }
        if (path == "/api/ai/settings")
        {
            std::lock_guard<std::mutex> lock(aiOpMutex);
            if (method == "GET")
            {
                nlohmann::json out = settingsJson();
                out["ok"] = true;
                respondJson(fd, out.dump());
                return;
            }
            if (method == "POST")
            {
                AI* ai = getSharedAI();
                SettingsResponse current = ai->getSettings();
                std::string apiKey = input.contains("apiKey") && input["apiKey"].is_string() ? input["apiKey"].get<std::string>() : current.apiKey;
                std::string baseUrl = input.contains("baseUrl") && input["baseUrl"].is_string() ? input["baseUrl"].get<std::string>() : current.baseUrl;
                std::string modelName = input.contains("modelName") && input["modelName"].is_string() ? input["modelName"].get<std::string>() : current.modelName;
                int maxTokens = input.contains("maxTokens") && input["maxTokens"].is_number() ? input["maxTokens"].get<int>() : current.maxTokens;
                double temperature = input.contains("temperature") && input["temperature"].is_number() ? input["temperature"].get<double>() : current.temperature;
                double topP = input.contains("topP") && input["topP"].is_number() ? input["topP"].get<double>() : current.topP;
                std::string systemPrompt = input.contains("systemPrompt") && input["systemPrompt"].is_string() ? input["systemPrompt"].get<std::string>() : current.systemPrompt;
                if (maxTokens <= 0) maxTokens = 1000;
                if (temperature < 0) temperature = 0;
                if (temperature > 2) temperature = 2;
                if (topP < 0) topP = 0;
                if (topP > 1) topP = 1;
                ai->setSettings(apiKey, baseUrl, modelName, maxTokens, temperature, topP, systemPrompt);
                nlohmann::json out = settingsJson();
                out["ok"] = true;
                respondJson(fd, out.dump());
                return;
            }
        }
        if (path == "/api/ai/models" && method == "POST")
        {
            std::lock_guard<std::mutex> lock(aiOpMutex);
            try
            {
                AI* ai = getSharedAI();
                std::vector<std::string> models = ai->getModels();
                nlohmann::json out;
                out["ok"] = true;
                out["models"] = models;
                try { out["balance"] = ai->getUserBalance(); } catch (...) {}
                respondJson(fd, out.dump());
            }
            catch (const std::exception& e)
            {
                nlohmann::json out;
                out["ok"] = false;
                out["error"] = e.what();
                respondJson(fd, out.dump());
            }
            return;
        }
        if (path == "/api/ai/conversations" && method == "GET")
        {
            std::lock_guard<std::mutex> lock(aiOpMutex);
            nlohmann::json arr = conversationsJson();
            respondJson(fd, arr.dump());
            return;
        }
        if (path == "/api/ai/state" && method == "GET")
        {
            std::lock_guard<std::mutex> lock(aiOpMutex);
            nlohmann::json out = stateJson();
            out["ok"] = true;
            respondJson(fd, out.dump());
            return;
        }
        if (path == "/api/ai/conversations/create" && method == "POST")
        {
            std::lock_guard<std::mutex> lock(aiOpMutex);
            std::string title = jsonString(input, "title", "新对话");
            if (title.empty()) title = "新对话";
            getSharedAI()->createConversation(title);
            nlohmann::json out = stateJson();
            out["ok"] = true;
            respondJson(fd, out.dump());
            return;
        }
        if (path == "/api/ai/conversations/load" && method == "POST")
        {
            std::lock_guard<std::mutex> lock(aiOpMutex);
            std::string id = jsonString(input, "id");
            if (id.empty()) throw std::runtime_error("缺少对话 ID");
            getSharedAI()->loadConversation(id);
            nlohmann::json out = stateJson();
            out["ok"] = true;
            respondJson(fd, out.dump());
            return;
        }
        if (path == "/api/ai/conversations/delete" && method == "POST")
        {
            std::lock_guard<std::mutex> lock(aiOpMutex);
            std::string id = jsonString(input, "id");
            if (id.empty()) throw std::runtime_error("缺少对话 ID");
            getSharedAI()->deleteConversation(id);
            nlohmann::json out;
            out["ok"] = true;
            out["state"] = stateJson();
            respondJson(fd, out.dump());
            return;
        }
        if (path == "/api/ai/conversations/rename" && method == "POST")
        {
            std::lock_guard<std::mutex> lock(aiOpMutex);
            std::string id = jsonString(input, "id");
            std::string title = jsonString(input, "title");
            if (id.empty() || title.empty()) throw std::runtime_error("参数不完整");
            getSharedAI()->updateConversationTitle(id, title);
            nlohmann::json out;
            out["ok"] = true;
            respondJson(fd, out.dump());
            return;
        }
        if (path == "/api/ai/chat" && method == "POST")
        {
            std::lock_guard<std::mutex> lock(aiOpMutex);
            std::string message = jsonString(input, "message");
            if (message.empty()) throw std::runtime_error("消息不能为空");
            AI* ai = getSharedAI();
            ai->addNode(ConversationNode::ROLE_USER, message);
            ai->generateResponse([](const std::string&) {});
            nlohmann::json out = stateJson();
            out["ok"] = true;
            respondJson(fd, out.dump());
            return;
        }
        if (path == "/api/ai/switch" && method == "POST")
        {
            std::lock_guard<std::mutex> lock(aiOpMutex);
            std::string nodeId = jsonString(input, "nodeId");
            if (nodeId.empty()) throw std::runtime_error("缺少节点 ID");
            getSharedAI()->switchNode(nodeId);
            nlohmann::json out = stateJson();
            out["ok"] = true;
            respondJson(fd, out.dump());
            return;
        }
        if (path == "/api/ai/migrate" && method == "POST")
        {
            std::lock_guard<std::mutex> lock(aiOpMutex);
            nlohmann::json out = getSharedAI()->migrateLegacy();
            out["ok"] = true;
            respondJson(fd, out.dump());
            return;
        }
        respondJson(fd, "{\"ok\":false,\"error\":\"not found\"}", 404);
    }
    catch (const std::exception& e)
    {
        nlohmann::json out;
        out["ok"] = false;
        out["error"] = e.what();
        respondJson(fd, out.dump());
    }
    catch (...)
    {
        respondJson(fd, "{\"ok\":false,\"error\":\"internal error\"}");
    }
}
