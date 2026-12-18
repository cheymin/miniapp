#include "Transfer.hpp"

#include <algorithm>
#include <cerrno>
#include <cctype>
#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <dirent.h>
#include <fcntl.h>
#include <map>
#include <netinet/in.h>
#include <nlohmann/json.hpp>
#include <arpa/inet.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <unistd.h>
#include <vector>

namespace
{
const char* kSettingsPath = "/userdisk/.cheymin/settings.json";
const char* kAiSettingsPath = "/userdisk/.cheymin/ai_settings.json";
const char* kShareDefault = "/userdisk/FastShare";
const size_t kMaxBody = 256u * 1024u * 1024u;

std::string urlDecode(const std::string& input)
{
    std::string out;
    out.reserve(input.size());
    for (size_t i = 0; i < input.size(); ++i)
    {
        if (input[i] == '%' && i + 2 < input.size())
        {
            auto hex = [](char c) -> int {
                if (c >= '0' && c <= '9') return c - '0';
                if (c >= 'a' && c <= 'f') return c - 'a' + 10;
                if (c >= 'A' && c <= 'F') return c - 'A' + 10;
                return -1;
            };
            int hi = hex(input[i + 1]);
            int lo = hex(input[i + 2]);
            if (hi >= 0 && lo >= 0)
            {
                out.push_back(static_cast<char>((hi << 4) | lo));
                i += 2;
                continue;
            }
        }
        out.push_back(input[i] == '+' ? ' ' : input[i]);
    }
    return out;
}

std::string queryParam(const std::string& query, const std::string& name)
{
    size_t start = 0;
    while (start <= query.size())
    {
        size_t end = query.find('&', start);
        if (end == std::string::npos) end = query.size();
        std::string pair = query.substr(start, end - start);
        size_t eq = pair.find('=');
        if (eq != std::string::npos && pair.substr(0, eq) == name)
        {
            return urlDecode(pair.substr(eq + 1));
        }
        start = end + 1;
    }
    return std::string();
}

std::string lower(std::string value)
{
    std::transform(value.begin(), value.end(), value.begin(),
                   [](unsigned char c) { return static_cast<char>(::tolower(c)); });
    return value;
}

bool safeName(const std::string& name)
{
    if (name.empty() || name == "." || name == "..") return false;
    if (name.find('/') != std::string::npos || name.find('\\') != std::string::npos) return false;
    if (name.find("..") != std::string::npos) return false;
    return true;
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

std::string mimeOf(const std::string& name)
{
    size_t dot = name.rfind('.');
    std::string ext = dot == std::string::npos ? "" : lower(name.substr(dot + 1));
    if (ext == "html" || ext == "htm") return "text/html; charset=utf-8";
    if (ext == "txt" || ext == "log" || ext == "md") return "text/plain; charset=utf-8";
    if (ext == "json") return "application/json; charset=utf-8";
    if (ext == "png") return "image/png";
    if (ext == "jpg" || ext == "jpeg") return "image/jpeg";
    if (ext == "gif") return "image/gif";
    if (ext == "webp") return "image/webp";
    if (ext == "mp3") return "audio/mpeg";
    if (ext == "m4a") return "audio/mp4";
    if (ext == "wav") return "audio/wav";
    if (ext == "mp4") return "video/mp4";
    if (ext == "mkv") return "video/x-matroska";
    if (ext == "zip" || ext == "amr") return "application/zip";
    if (ext == "pdf") return "application/pdf";
    return "application/octet-stream";
}

std::string queryEscape(const std::string& value)
{
    static const char* hex = "0123456789ABCDEF";
    std::string out;
    for (unsigned char c : value)
    {
        if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') ||
            c == '-' || c == '_' || c == '.' || c == '~')
        {
            out.push_back(static_cast<char>(c));
        }
        else
        {
            out.push_back('%');
            out.push_back(hex[c >> 4]);
            out.push_back(hex[c & 0x0F]);
        }
    }
    return out;
}

std::string jsonEscape(const std::string& value)
{
    std::string out;
    for (char c : value)
    {
        switch (c)
        {
        case '"': out += "\\\""; break;
        case '\\': out += "\\\\"; break;
        case '\n': out += "\\n"; break;
        case '\r': out += "\\r"; break;
        case '\t': out += "\\t"; break;
        default:
            if (static_cast<unsigned char>(c) < 0x20) out += ' ';
            else out.push_back(c);
        }
    }
    return out;
}

std::string humanSize(long long size)
{
    char buffer[64];
    if (size < 1024) ::snprintf(buffer, sizeof(buffer), "%lld B", size);
    else if (size < 1024LL * 1024) ::snprintf(buffer, sizeof(buffer), "%.1f K", size / 1024.0);
    else if (size < 1024LL * 1024 * 1024) ::snprintf(buffer, sizeof(buffer), "%.1f M", size / 1024.0 / 1024.0);
    else ::snprintf(buffer, sizeof(buffer), "%.1f G", size / 1024.0 / 1024.0 / 1024.0);
    return buffer;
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

nlohmann::json readJsonObject(const char* path)
{
    nlohmann::json value = nlohmann::json::object();
    FILE* fp = ::fopen(path, "rb");
    if (!fp) return value;
    std::string raw;
    char buffer[1024];
    size_t got = 0;
    while ((got = ::fread(buffer, 1, sizeof(buffer), fp)) > 0) raw.append(buffer, got);
    ::fclose(fp);
    try
    {
        nlohmann::json parsed = nlohmann::json::parse(raw);
        if (parsed.is_object()) value = parsed;
    }
    catch (...)
    {
        value = nlohmann::json::object();
    }
    return value;
}

bool writeJsonObject(const char* path, const nlohmann::json& value)
{
    ::mkdir("/userdisk/.cheymin", 0755);
    std::string temp = std::string(path) + ".tmp";
    FILE* out = ::fopen(temp.c_str(), "wb");
    if (!out) return false;
    std::string data = value.dump(2);
    size_t written = ::fwrite(data.data(), 1, data.size(), out);
    ::fclose(out);
    if (written != data.size())
    {
        ::remove(temp.c_str());
        return false;
    }
    ::rename(temp.c_str(), path);
    return true;
}

std::string settingsJson()
{
    nlohmann::json app = readJsonObject(kSettingsPath);
    nlohmann::json ai = readJsonObject(kAiSettingsPath);
    nlohmann::json out = nlohmann::json::object();
    out["apiKey"] = ai.value("apiKey", app.value("apiKey", std::string("")));
    out["baseUrl"] = ai.value("baseUrl", std::string(""));
    out["modelName"] = ai.value("modelName", std::string("deepseek-chat"));
    out["maxTokens"] = ai.value("maxTokens", 1000);
    out["temperature"] = ai.value("temperature", 0.7);
    out["topP"] = ai.value("topP", 1.0);
    out["systemPrompt"] = ai.value("systemPrompt", std::string(""));
    out["galleryDir"] = app.value("galleryDir", std::string("/userdisk"));
    out["viewerBarHideMs"] = app.value("viewerBarHideMs", 2000);
    out["viewerSwipe"] = app.value("viewerSwipe", true);
    out["desktopBackground"] = app.value("desktopBackground", std::string(""));
    return out.dump();
}

const char* kPageHtml = R"HTMLPAGE(<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pentool 文件快传</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#07070c;color:#f2f2f7;font-family:-apple-system,"PingFang SC",sans-serif;padding:16px}
h1{font-size:22px;margin:0 0 4px;letter-spacing:.5px}
.addr{font-size:13px;color:#8e8e93;margin-bottom:14px}
.card{background:#1c1c1e;border:1px solid #2c2c2e;border-radius:16px;padding:14px;margin-bottom:12px}
h2{font-size:15px;margin:0 0 10px;color:#f2f2f7}
input[type=text],input[type=password],textarea{width:100%;margin:5px 0 12px;padding:9px 11px;border-radius:10px;border:1px solid #3a3a3c;background:#111113;color:#f2f2f7;font-size:14px}
textarea{min-height:74px;resize:vertical}
input[type=file]{width:100%;color:#c7c7cc;font-size:13px}
button{height:38px;padding:0 16px;border:0;border-radius:10px;background:#0a84ff;color:#fff;font-size:14px;font-weight:600}
button.ghost{background:#2c2c2e;color:#d1d1d6}button:active{opacity:.8}
ul{list-style:none;margin:0;padding:0}li{display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid #2c2c2e}
li:last-child{border-bottom:0}.name{font-size:14px;word-break:break-all}.size{font-size:11px;color:#8e8e93;margin-top:2px}
a{color:#0a84ff;text-decoration:none;font-size:13px;margin-left:8px}
.st{font-size:12px;color:#8e8e93;margin-top:8px}
label{display:block;font-size:12px;color:#8e8e93;margin-top:6px}
.tabs{display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap}
.tab{height:30px;padding:0 12px;border:0;border-radius:9px;background:#2c2c2e;color:#c7c7cc;font-size:12px;font-weight:500}
.tab.on{background:#0a84ff;color:#fff}
.panel{display:none}.panel.on{display:block}
.row{display:flex;align-items:center;justify-content:space-between}
</style></head><body>
<h1>Pentool 文件快传</h1>
<div class="addr" id="addr">共享目录：__ROOT__</div>

<div class="card">
  <input type="file" id="f" multiple>
  <div style="margin-top:10px;display:flex;gap:8px"><button onclick="up()">上传到笔</button>
  <button class="ghost" onclick="load()">刷新列表</button></div>
  <div class="st" id="st"></div>
</div>

<div class="card"><h2>共享文件</h2><ul id="list"></ul></div>

<div class="card"><h2>网页设置</h2>
  <div class="tabs">
    <button class="tab on" id="tab-ai" onclick="showTab('ai')">AI 接口</button>
    <button class="tab" id="tab-model" onclick="showTab('model')">模型参数</button>
    <button class="tab" id="tab-app" onclick="showTab('app')">应用设置</button>
  </div>

  <div class="panel on" id="panel-ai">
    <label>API 密钥</label><input type="password" id="apiKey" placeholder="sk-...">
    <label>基础 URL</label><input type="text" id="baseUrl" placeholder="https://api.deepseek.com/">
    <label>模型名称</label><input type="text" id="modelName" placeholder="deepseek-chat">
  </div>

  <div class="panel" id="panel-model">
    <label>最大 Token 数</label><input type="text" id="maxTokens" placeholder="1000">
    <label>温度（0 - 1）</label><input type="text" id="temperature" placeholder="0.7">
    <label>Top-P（0 - 1）</label><input type="text" id="topP" placeholder="1.0">
    <label>系统提示词</label><textarea id="systemPrompt" placeholder="你是 Pentool 助手…"></textarea>
  </div>

  <div class="panel" id="panel-app">
    <label>图库默认目录</label><input type="text" id="galleryDir" placeholder="/userdisk">
    <label>查看器工具条隐藏毫秒（0 = 永久隐藏）</label><input type="text" id="viewerBarHideMs" placeholder="2000">
    <label>桌面背景路径</label><input type="text" id="desktopBackground" placeholder="留空使用默认背景">
    <label style="display:flex;align-items:center;gap:8px;margin-top:10px"><input type="checkbox" id="viewerSwipe" style="width:auto;height:auto">允许滑动切换图片</label>
  </div>

  <div style="margin-top:12px"><button onclick="save()">保存设置</button><div class="st" id="sst"></div></div>
</div>

<script>
function fmt(n){if(n<1024)return n+' B';if(n<1048576)return (n/1024).toFixed(1)+' K';if(n<1073741824)return (n/1048576).toFixed(1)+' M';return (n/1073741824).toFixed(1)+' G'}
function showTab(name){
  ['ai','model','app'].forEach(function(k){
    document.getElementById('tab-'+k).className='tab'+(k===name?' on':'');
    document.getElementById('panel-'+k).className='panel'+(k===name?' on':'');
  });
}
function load(){fetch('/api/list').then(r=>r.json()).then(d=>{
  var ul=document.getElementById('list');ul.innerHTML='';
  (d.files||[]).forEach(function(f){
    var li=document.createElement('li');
    li.innerHTML='<div><div class="name">'+f.name+'</div><div class="size">'+fmt(f.size)+'</div></div>'+
      '<div><a href="/download?name='+encodeURIComponent(f.name)+'">下载</a>'+
      '<a href="#" onclick="del(\''+encodeURIComponent(f.name)+'\');return false" style="color:#ff6961">删除</a></div>';
    ul.appendChild(li);
  });
  if(!(d.files||[]).length)ul.innerHTML='<li><span class="size">暂无文件</span></li>';
})}
function del(name){if(!confirm('删除 '+decodeURIComponent(name)+' ?'))return;fetch('/api/delete?name='+name).then(load)}
function up(){
  var files=document.getElementById('f').files;if(!files.length)return;
  var fd=new FormData();for(var i=0;i<files.length;i++)fd.append('file',files[i]);
  document.getElementById('st').textContent='上传中…';
  fetch('/api/upload',{method:'POST',body:fd}).then(r=>r.json()).then(d=>{
    document.getElementById('st').textContent=d.ok?('已上传 '+(d.count||0)+' 个文件'):('失败：'+(d.error||'未知错误'));load();
  }).catch(e=>{document.getElementById('st').textContent='上传失败：'+e});
}
function loadSettings(){fetch('/api/settings').then(r=>r.json()).then(d=>{
  document.getElementById('apiKey').value=d.apiKey||'';
  document.getElementById('baseUrl').value=d.baseUrl||'';
  document.getElementById('modelName').value=d.modelName||'';
  document.getElementById('maxTokens').value=String(d.maxTokens===undefined?1000:d.maxTokens);
  document.getElementById('temperature').value=String(d.temperature===undefined?0.7:d.temperature);
  document.getElementById('topP').value=String(d.topP===undefined?1.0:d.topP);
  document.getElementById('systemPrompt').value=d.systemPrompt||'';
  document.getElementById('galleryDir').value=d.galleryDir||'';
  document.getElementById('viewerBarHideMs').value=String(d.viewerBarHideMs===undefined?2000:d.viewerBarHideMs);
  document.getElementById('viewerSwipe').checked=d.viewerSwipe!==false;
  document.getElementById('desktopBackground').value=d.desktopBackground||'';
})}
function save(){
  var body={apiKey:document.getElementById('apiKey').value,
    baseUrl:document.getElementById('baseUrl').value,
    modelName:document.getElementById('modelName').value,
    maxTokens:Number(document.getElementById('maxTokens').value)||1000,
    temperature:Number(document.getElementById('temperature').value),
    topP:Number(document.getElementById('topP').value),
    systemPrompt:document.getElementById('systemPrompt').value,
    galleryDir:document.getElementById('galleryDir').value,
    viewerBarHideMs:Number(document.getElementById('viewerBarHideMs').value)||0,
    viewerSwipe:document.getElementById('viewerSwipe').checked,
    desktopBackground:document.getElementById('desktopBackground').value};
  if(!Number.isFinite(body.temperature))body.temperature=0.7;
  if(!Number.isFinite(body.topP))body.topP=1.0;
  fetch('/api/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
    .then(r=>r.json()).then(d=>{document.getElementById('sst').textContent=d.ok?'已保存到 AI 配置':'保存失败'});
}
load();loadSettings();
</script></body></html>)HTMLPAGE";

struct Request
{
    std::string method;
    std::string path;
    std::string query;
    std::string version;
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
    req.version = first.substr(sp2 + 1);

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

std::string multipartFilename(const std::string& headers)
{
    size_t pos = headers.find("filename=\"");
    if (pos == std::string::npos) return std::string();
    pos += 10;
    size_t end = headers.find('"', pos);
    if (end == std::string::npos) return std::string();
    return headers.substr(pos, end - pos);
}

} // namespace

TransferServer::TransferServer() {}

TransferServer::~TransferServer()
{
    stop();
}

bool TransferServer::running() const { return active.load(); }
int TransferServer::port() const { return boundPort; }

std::string TransferServer::root() const
{
    std::lock_guard<std::mutex> lock(mutex);
    return shareRoot;
}

std::string TransferServer::url() const
{
    std::lock_guard<std::mutex> lock(mutex);
    return shareUrl;
}

bool TransferServer::start(int port, const std::string& root, int& actualPort,
                           std::string& url, std::string& error)
{
    if (active.load())
    {
        actualPort = boundPort;
        url = this->url();
        return true;
    }

    std::string share = root.empty() ? kShareDefault : root;
    if (share.empty() || share[0] != '/') share = kShareDefault;
    ::mkdir("/userdisk", 0755);
    ::mkdir("/userdisk/.cheymin", 0755);
    // 逐级创建共享目录
    std::string current;
    size_t index = 0;
    while (index <= share.size())
    {
        size_t slash = share.find('/', index + 1);
        if (slash == std::string::npos) slash = share.size();
        current = share.substr(0, slash);
        if (current.size() > 1) ::mkdir(current.c_str(), 0755);
        if (slash == share.size()) break;
        index = slash;
    }

    int base = port > 0 ? port : 8080;
    if (base < 1024) base = 8080;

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
            ::listen(fd, 8) == 0)
        {
            chosen = candidate;
            break;
        }
        ::close(fd);
        fd = -1;
    }
    if (fd < 0)
    {
        error = "端口被占用，无法启动快传";
        return false;
    }

    {
        std::lock_guard<std::mutex> lock(mutex);
        shareRoot = share;
        boundPort = chosen;
        shareUrl = "http://" + localIp() + ":" + std::to_string(chosen);
        error.clear();
    }
    listenFd = fd;
    active = true;
    worker = std::thread([this]() { loop(); });

    actualPort = chosen;
    url = this->url();
    return true;
}

void TransferServer::stop()
{
    if (!active.exchange(false)) return;

    int fd = listenFd.exchange(-1);
    if (fd >= 0)
    {
        ::shutdown(fd, SHUT_RDWR);
        ::close(fd);
    }
    int client = clientFd.exchange(-1);
    if (client >= 0) ::shutdown(client, SHUT_RDWR);

    if (worker.joinable()) worker.join();
}

void TransferServer::loop()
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

        timeval timeout{};
        timeout.tv_sec = 20;
        timeout.tv_usec = 0;
        ::setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof(timeout));
        ::setsockopt(client, SOL_SOCKET, SO_SNDTIMEO, &timeout, sizeof(timeout));

        clientFd = client;
        handleClient(client);
        clientFd = -1;
        ::close(client);
    }
}

void TransferServer::respond(int fd, int code, const std::string& status, const std::string& type,
                             const std::string& body, bool download, const std::string& filename)
{
    std::string head = "HTTP/1.1 " + std::to_string(code) + " " + status + "\r\n";
    head += "Content-Type: " + type + "\r\n";
    head += "Content-Length: " + std::to_string(body.size()) + "\r\n";
    head += "Cache-Control: no-store\r\nConnection: close\r\n";
    if (download && !filename.empty())
    {
        head += "Content-Disposition: attachment; filename=\"" + filename + "\"; filename*=UTF-8''" +
                queryEscape(filename) + "\r\n";
    }
    head += "\r\n";
    writeAll(fd, head.data(), head.size());
    if (!body.empty()) writeAll(fd, body.data(), body.size());
}

void TransferServer::handleClient(int fd)
{
    Request req;
    if (!readRequest(fd, req)) return;

    if (req.method == "GET" && (req.path == "/" || req.path == "/index.html"))
    {
        std::string rootCopy;
        {
            std::lock_guard<std::mutex> lock(mutex);
            rootCopy = shareRoot;
        }
        std::string page = kPageHtml;
        size_t pos = 0;
        while ((pos = page.find("__ROOT__", pos)) != std::string::npos)
        {
            page.replace(pos, 8, rootCopy);
            pos += rootCopy.size();
        }
        respond(fd, 200, "OK", "text/html; charset=utf-8", page);
        return;
    }

    if (req.path == "/api/list" && req.method == "GET")
    {
        serveList(fd);
        return;
    }
    if (req.path == "/download" && req.method == "GET")
    {
        serveFile(fd, queryParam(req.query, "name"));
        return;
    }
    if (req.path == "/api/delete" && req.method == "GET")
    {
        std::string name = queryParam(req.query, "name");
        bool ok = false;
        if (safeName(name))
        {
            std::string rootCopy;
            {
                std::lock_guard<std::mutex> lock(mutex);
                rootCopy = shareRoot;
            }
            std::string full = rootCopy + "/" + name;
            ok = ::unlink(full.c_str()) == 0;
        }
        std::string body = std::string("{\"ok\":") + (ok ? "true" : "false") + "}";
        respond(fd, 200, "OK", "application/json; charset=utf-8", body);
        return;
    }
    if (req.path == "/api/settings")
    {
        if (req.method == "GET") serveSettings(fd);
        else saveSettings(fd, req.body);
        return;
    }
    if (req.path == "/api/upload" && req.method == "POST")
    {
        handleUpload(fd, req.header("content-type"), req.body);
        return;
    }

    respond(fd, 404, "Not Found", "text/plain; charset=utf-8", "Not Found");
}

void TransferServer::serveList(int fd)
{
    std::string rootCopy;
    {
        std::lock_guard<std::mutex> lock(mutex);
        rootCopy = shareRoot;
    }

    struct Entry { std::string name; long long size; };
    std::vector<Entry> entries;
    DIR* dir = ::opendir(rootCopy.c_str());
    if (dir)
    {
        dirent* item = nullptr;
        while ((item = ::readdir(dir)) != nullptr)
        {
            std::string name = item->d_name;
            if (!safeName(name)) continue;
            if (name.size() && name[0] == '.') continue;
            std::string full = rootCopy + "/" + name;
            struct stat info{};
            if (::stat(full.c_str(), &info) != 0 || !S_ISREG(info.st_mode)) continue;
            entries.push_back({name, static_cast<long long>(info.st_size)});
        }
        ::closedir(dir);
    }
    std::sort(entries.begin(), entries.end(), [](const Entry& a, const Entry& b) { return a.name < b.name; });

    std::string body = "{\"files\":[";
    for (size_t i = 0; i < entries.size(); ++i)
    {
        if (i) body += ",";
        body += "{\"name\":\"" + jsonEscape(entries[i].name) + "\",\"size\":" +
                std::to_string(entries[i].size) + ",\"sizeText\":\"" +
                humanSize(entries[i].size) + "\"}";
    }
    body += "]}";
    respond(fd, 200, "OK", "application/json; charset=utf-8", body);
}

void TransferServer::serveFile(int fd, const std::string& name)
{
    if (!safeName(name))
    {
        respond(fd, 400, "Bad Request", "text/plain; charset=utf-8", "bad name");
        return;
    }
    std::string rootCopy;
    {
        std::lock_guard<std::mutex> lock(mutex);
        rootCopy = shareRoot;
    }
    std::string full = rootCopy + "/" + name;
    FILE* fp = ::fopen(full.c_str(), "rb");
    if (!fp)
    {
        respond(fd, 404, "Not Found", "text/plain; charset=utf-8", "not found");
        return;
    }
    ::fseek(fp, 0, SEEK_END);
    long length = ::ftell(fp);
    ::fseek(fp, 0, SEEK_SET);
    if (length < 0) length = 0;

    std::string head = "HTTP/1.1 200 OK\r\nContent-Type: " + mimeOf(name) + "\r\n";
    head += "Content-Length: " + std::to_string(length) + "\r\n";
    head += "Content-Disposition: attachment; filename=\"" + name + "\"; filename*=UTF-8''" +
            queryEscape(name) + "\r\n";
    head += "Connection: close\r\n\r\n";
    writeAll(fd, head.data(), head.size());

    std::vector<char> buffer(64 * 1024);
    size_t got = 0;
    while ((got = ::fread(buffer.data(), 1, buffer.size(), fp)) > 0)
    {
        writeAll(fd, buffer.data(), got);
    }
    ::fclose(fp);
}

void TransferServer::serveSettings(int fd)
{
    respond(fd, 200, "OK", "application/json; charset=utf-8", settingsJson());
}

void TransferServer::saveSettings(int fd, const std::string& body)
{
    nlohmann::json incoming;
    try
    {
        incoming = nlohmann::json::parse(body);
    }
    catch (...)
    {
        respond(fd, 400, "Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"bad json\"}");
        return;
    }

    nlohmann::json app = readJsonObject(kSettingsPath);
    nlohmann::json ai = readJsonObject(kAiSettingsPath);

    const char* aiTextKeys[] = {"apiKey", "baseUrl", "modelName", "systemPrompt"};
    for (const char* key : aiTextKeys)
    {
        if (incoming.contains(key) && incoming[key].is_string())
            ai[key] = incoming[key];
    }
    if (!incoming.contains("baseUrl") && incoming.contains("apiBaseUrl") && incoming["apiBaseUrl"].is_string())
        ai["baseUrl"] = incoming["apiBaseUrl"];
    if (!incoming.contains("modelName") && incoming.contains("apiModel") && incoming["apiModel"].is_string())
        ai["modelName"] = incoming["apiModel"];
    if (ai.contains("baseUrl") && ai["baseUrl"].is_string())
    {
        std::string url = ai["baseUrl"].get<std::string>();
        if (!url.empty() && url.back() != '/') url += '/';
        ai["baseUrl"] = url;
    }
    if (incoming.contains("maxTokens") && incoming["maxTokens"].is_number())
        ai["maxTokens"] = static_cast<int>(incoming["maxTokens"].get<double>());
    if (incoming.contains("temperature") && incoming["temperature"].is_number())
        ai["temperature"] = incoming["temperature"].get<double>();
    if (incoming.contains("topP") && incoming["topP"].is_number())
        ai["topP"] = incoming["topP"].get<double>();

    const char* appTextKeys[] = {"galleryDir", "desktopBackground"};
    for (const char* key : appTextKeys)
    {
        if (incoming.contains(key) && incoming[key].is_string())
            app[key] = incoming[key];
    }
    if (incoming.contains("viewerBarHideMs") && incoming["viewerBarHideMs"].is_number())
        app["viewerBarHideMs"] = incoming["viewerBarHideMs"];
    if (incoming.contains("viewerSwipe") && incoming["viewerSwipe"].is_boolean())
        app["viewerSwipe"] = incoming["viewerSwipe"];

    if (!writeJsonObject(kSettingsPath, app) || !writeJsonObject(kAiSettingsPath, ai))
    {
        respond(fd, 500, "Internal Error", "application/json; charset=utf-8", "{\"ok\":false}");
        return;
    }
    respond(fd, 200, "OK", "application/json; charset=utf-8", "{\"ok\":true}");
}

void TransferServer::handleUpload(int fd, const std::string& contentType, const std::string& body)
{
    std::string boundary;
    size_t pos = contentType.find("boundary=");
    if (pos != std::string::npos)
    {
        boundary = contentType.substr(pos + 9);
        if (!boundary.empty() && boundary[0] == '"')
        {
            boundary = boundary.substr(1, boundary.find('"', 1) - 1);
        }
    }
    if (boundary.empty() || body.empty())
    {
        respond(fd, 400, "Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"bad form\"}");
        return;
    }

    std::string rootCopy;
    {
        std::lock_guard<std::mutex> lock(mutex);
        rootCopy = shareRoot;
    }

    const std::string delimiter = "--" + boundary;
    const std::string separator = "\r\n\r\n";
    int saved = 0;
    std::string error;

    size_t cursor = 0;
    while (true)
    {
        size_t start = body.find(delimiter, cursor);
        if (start == std::string::npos) break;
        start += delimiter.size();
        if (body.compare(start, 2, "--") == 0) break;
        if (body.compare(start, 2, "\r\n") == 0) start += 2;

        size_t headerEnd = body.find(separator, start);
        if (headerEnd == std::string::npos) break;
        std::string headers = body.substr(start, headerEnd - start);
        size_t dataStart = headerEnd + separator.size();
        size_t dataEnd = body.find("\r\n" + delimiter, dataStart);
        if (dataEnd == std::string::npos) dataEnd = body.size();

        std::string name = multipartFilename(headers);
        if (!name.empty())
        {
            size_t slash = name.find_last_of("/\\");
            if (slash != std::string::npos) name = name.substr(slash + 1);
            if (safeName(name))
            {
                std::string full = rootCopy + "/" + name;
                FILE* out = ::fopen(full.c_str(), "wb");
                if (out)
                {
                    ::fwrite(body.data() + dataStart, 1, dataEnd - dataStart, out);
                    ::fclose(out);
                    saved += 1;
                }
                else
                {
                    error = "无法写入 " + name;
                }
            }
        }
        cursor = dataEnd;
    }

    std::string result = "{\"ok\":" + std::string(error.empty() ? "true" : "false") +
                         ",\"count\":" + std::to_string(saved);
    if (!error.empty()) result += ",\"error\":\"" + jsonEscape(error) + "\"";
    result += "}";
    respond(fd, 200, "OK", "application/json; charset=utf-8", result);
}
