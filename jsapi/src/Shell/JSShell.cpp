#include "JSShell.hpp"
#include <Exceptions/AssertFailed.hpp>
#include <nlohmann/json.hpp>

#include <algorithm>
#include <cstdio>
#include <cstring>
#include <cerrno>
#include <dirent.h>
#include <fcntl.h>
#include <fstream>
#include <signal.h>
#include <sys/ioctl.h>
#include <sys/wait.h>
#include <sstream>
#include <stdexcept>
#include <sys/stat.h>
#include <unistd.h>
#include <vector>

using json = nlohmann::json;

namespace
{
std::string joinPath(const std::string& base, const std::string& name)
{
    if (base.empty()) return name;
    if (base.back() == '/') return base + name;
    return base + "/" + name;
}

bool statPath(const std::string& path, struct stat& st)
{
    return ::lstat(path.c_str(), &st) == 0;
}

bool isDirectory(const std::string& path)
{
    struct stat st;
    return statPath(path, st) && S_ISDIR(st.st_mode);
}

std::string readFile(const std::string& path, size_t maxBytes)
{
    std::ifstream in(path, std::ios::binary);
    if (!in) throw std::runtime_error("无法打开文件: " + path);
    std::string data;
    data.resize(maxBytes);
    in.read(&data[0], static_cast<std::streamsize>(maxBytes));
    data.resize(static_cast<size_t>(in.gcount()));
    return data;
}

void writeFile(const std::string& path, const std::string& data)
{
    std::ofstream out(path, std::ios::binary | std::ios::trunc);
    if (!out) throw std::runtime_error("无法写入文件: " + path);
    out.write(data.data(), static_cast<std::streamsize>(data.size()));
    if (!out) throw std::runtime_error("写入失败: " + path);
}

void removeAll(const std::string& path)
{
    struct stat st;
    if (!statPath(path, st)) return;
    if (!S_ISDIR(st.st_mode))
    {
        if (::unlink(path.c_str()) != 0) throw std::runtime_error("删除失败: " + path);
        return;
    }

    DIR* dir = ::opendir(path.c_str());
    if (!dir) throw std::runtime_error("无法打开目录: " + path);
    struct dirent* entry;
    while ((entry = ::readdir(dir)) != nullptr)
    {
        std::string name = entry->d_name;
        if (name == "." || name == "..") continue;
        removeAll(joinPath(path, name));
    }
    ::closedir(dir);
    if (::rmdir(path.c_str()) != 0) throw std::runtime_error("删除目录失败: " + path);
}

void copyAll(const std::string& from, const std::string& to)
{
    struct stat st;
    if (!statPath(from, st)) throw std::runtime_error("源文件不存在: " + from);

    if (!S_ISDIR(st.st_mode))
    {
        std::ifstream in(from, std::ios::binary);
        if (!in) throw std::runtime_error("无法读取: " + from);
        std::ofstream out(to, std::ios::binary | std::ios::trunc);
        if (!out) throw std::runtime_error("无法写入: " + to);
        out << in.rdbuf();
        if (!in.eof() && in.fail()) throw std::runtime_error("复制失败: " + from);
        return;
    }

    if (::mkdir(to.c_str(), 0777) != 0 && !isDirectory(to))
        throw std::runtime_error("创建目录失败: " + to);

    DIR* dir = ::opendir(from.c_str());
    if (!dir) throw std::runtime_error("无法打开目录: " + from);
    struct dirent* entry;
    while ((entry = ::readdir(dir)) != nullptr)
    {
        std::string name = entry->d_name;
        if (name == "." || name == "..") continue;
        copyAll(joinPath(from, name), joinPath(to, name));
    }
    ::closedir(dir);
}
} // namespace

JSShell::JSShell() {}
JSShell::~JSShell() {}

void JSShell::ensure()
{
    if (shell == nullptr) shell = std::make_unique<Shell>();
}

void JSShell::initialize(JQFunctionInfo& info)
{
    try
    {
        ASSERT(info.Length() == 0);
        std::lock_guard<std::mutex> lock(mutex);
        ensure();
        info.GetReturnValue().Set(true);
    }
    catch (const std::exception& e)
    {
        info.GetReturnValue().ThrowInternalError(e.what());
    }
}

void JSShell::exec(JQAsyncInfo& info)
{
    try
    {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());

        std::string cmd = info[0].string_value();
        {
            std::lock_guard<std::mutex> lock(mutex);
            ensure();
        }
        std::string output = shell->exec(cmd);
        info.post(output);
    }
    catch (const std::exception& e)
    {
        info.postError(e.what());
    }
}

void JSShell::list(JQAsyncInfo& info)
{
    try
    {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());
        std::string path = info[0].string_value();
        if (path.empty()) path = "/";
        if (!isDirectory(path)) throw std::runtime_error("不是目录: " + path);

        struct Entry
        {
            std::string name;
            std::string full;
            bool dir;
            long long size;
            long long mtime;
        };
        std::vector<Entry> entries;

        DIR* dir = ::opendir(path.c_str());
        if (!dir) throw std::runtime_error("无法打开目录: " + path);
        struct dirent* item;
        while ((item = ::readdir(dir)) != nullptr)
        {
            std::string name = item->d_name;
            if (name == "." || name == "..") continue;
            std::string full = joinPath(path, name);
            struct stat st;
            if (!statPath(full, st)) continue;
            entries.push_back({name, full, S_ISDIR(st.st_mode),
                               static_cast<long long>(st.st_size),
                               static_cast<long long>(st.st_mtime)});
        }
        ::closedir(dir);

        std::sort(entries.begin(), entries.end(), [](const Entry& a, const Entry& b) {
            if (a.dir != b.dir) return a.dir > b.dir;
            std::string la = a.name, lb = b.name;
            std::transform(la.begin(), la.end(), la.begin(), ::tolower);
            std::transform(lb.begin(), lb.end(), lb.begin(), ::tolower);
            return la < lb;
        });

        json arr = json::array();
        for (const auto& e : entries)
        {
            arr.push_back({{"name", e.name},
                           {"path", e.full},
                           {"dir", e.dir},
                           {"size", e.size},
                           {"mtime", e.mtime}});
        }
        info.post(arr.dump());
    }
    catch (const std::exception& e)
    {
        info.postError(e.what());
    }
}

void JSShell::stat(JQAsyncInfo& info)
{
    try
    {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());
        std::string path = info[0].string_value();
        struct stat st;
        if (!statPath(path, st)) throw std::runtime_error("路径不存在: " + path);
        json obj = {{"path", path},
                    {"dir", S_ISDIR(st.st_mode)},
                    {"size", static_cast<long long>(st.st_size)},
                    {"mtime", static_cast<long long>(st.st_mtime)}};
        info.post(obj.dump());
    }
    catch (const std::exception& e)
    {
        info.postError(e.what());
    }
}

void JSShell::mkdir(JQAsyncInfo& info)
{
    try
    {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());
        std::string path = info[0].string_value();
        if (path.empty()) throw std::runtime_error("路径为空");
        if (::mkdir(path.c_str(), 0777) != 0 && !isDirectory(path))
            throw std::runtime_error("创建目录失败: " + path);
        info.post(true);
    }
    catch (const std::exception& e)
    {
        info.postError(e.what());
    }
}

void JSShell::removePath(JQAsyncInfo& info)
{
    try
    {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());
        std::string path = info[0].string_value();
        if (path == "/" || path.empty() || path == "/userdisk" || path == "/sdcard")
            throw std::runtime_error("不允许删除该目录");
        removeAll(path);
        info.post(true);
    }
    catch (const std::exception& e)
    {
        info.postError(e.what());
    }
}

void JSShell::rename(JQAsyncInfo& info)
{
    try
    {
        ASSERT(info.Length() == 2);
        ASSERT(info[0].is_string());
        ASSERT(info[1].is_string());
        std::string from = info[0].string_value();
        std::string to = info[1].string_value();
        if (::rename(from.c_str(), to.c_str()) != 0)
            throw std::runtime_error("重命名失败: " + from);
        info.post(true);
    }
    catch (const std::exception& e)
    {
        info.postError(e.what());
    }
}

void JSShell::copy(JQAsyncInfo& info)
{
    try
    {
        ASSERT(info.Length() == 2);
        ASSERT(info[0].is_string());
        ASSERT(info[1].is_string());
        copyAll(info[0].string_value(), info[1].string_value());
        info.post(true);
    }
    catch (const std::exception& e)
    {
        info.postError(e.what());
    }
}

void JSShell::readText(JQAsyncInfo& info)
{
    try
    {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());
        info.post(readFile(info[0].string_value(), 256 * 1024));
    }
    catch (const std::exception& e)
    {
        info.postError(e.what());
    }
}

void JSShell::writeText(JQAsyncInfo& info)
{
    try
    {
        ASSERT(info.Length() == 2);
        ASSERT(info[0].is_string());
        ASSERT(info[1].is_string());
        writeFile(info[0].string_value(), info[1].string_value());
        info.post(true);
    }
    catch (const std::exception& e)
    {
        info.postError(e.what());
    }
}

void JSShell::exists(JQAsyncInfo& info)
{
    try
    {
        ASSERT(info.Length() == 1);
        ASSERT(info[0].is_string());
        struct stat st;
        info.post(statPath(info[0].string_value(), st));
    }
    catch (const std::exception& e)
    {
        info.postError(e.what());
    }
}

#ifndef TIOCSPTLCK
#define TIOCSPTLCK 0x40045431
#endif
#ifndef TIOCGPTN
#define TIOCGPTN 0x80045430
#endif
#ifndef TIOCSCTTY
#define TIOCSCTTY 0x540E
#endif

static int openPtyMaster(std::string& slaveName)
{
    int master = ::open("/dev/ptmx", O_RDWR | O_NOCTTY);
    if (master < 0) return -1;
    int unlock = 0;
    if (::ioctl(master, TIOCSPTLCK, &unlock) != 0)
    {
        ::close(master);
        return -1;
    }
    unsigned int ptn = 0;
    if (::ioctl(master, TIOCGPTN, &ptn) != 0)
    {
        ::close(master);
        return -1;
    }
    slaveName = "/dev/pts/" + std::to_string(ptn);
    return master;
}

static void stopPtySession(int& fd, pid_t& pid)
{
    if (fd >= 0)
    {
        ::close(fd);
        fd = -1;
    }
    if (pid > 0)
    {
        ::kill(-pid, SIGHUP);
        ::kill(pid, SIGHUP);
        ::usleep(60 * 1000);
        ::kill(-pid, SIGKILL);
        ::kill(pid, SIGKILL);
        int status = 0;
        for (int i = 0; i < 20; ++i)
        {
            pid_t ret = ::waitpid(pid, &status, WNOHANG);
            if (ret == pid || ret < 0) break;
            ::usleep(20 * 1000);
        }
        pid = -1;
    }
}

void JSShell::ptyStart(JQFunctionInfo& info)
{
    try
    {
        std::string cwd = "/userdisk";
        if (info.Length() > 0 && !JS_IsUndefined(info[0]) && !JS_IsNull(info[0]))
        {
            std::string value = JQString(info.GetContext(), info[0]).getString();
            if (!value.empty()) cwd = value;
        }
        std::lock_guard<std::mutex> lock(ptyMutex);
        stopPtySession(ptyFd, ptyPid);

        std::string slaveName;
        int master = openPtyMaster(slaveName);
        if (master < 0)
            throw std::runtime_error("无法打开 PTY，设备可能不支持伪终端");

        pid_t pid = ::fork();
        if (pid < 0)
        {
            ::close(master);
            throw std::runtime_error("无法创建终端进程");
        }
        if (pid == 0)
        {
            ::setsid();
            int slave = ::open(slaveName.c_str(), O_RDWR);
            if (slave < 0) ::_exit(127);
            ::ioctl(slave, TIOCSCTTY, 0);
            ::dup2(slave, STDIN_FILENO);
            ::dup2(slave, STDOUT_FILENO);
            ::dup2(slave, STDERR_FILENO);
            if (slave > STDERR_FILENO) ::close(slave);
            ::close(master);
            if (!cwd.empty()) ::chdir(cwd.c_str());
            ::setenv("TERM", "xterm-256color", 1);
            ::setenv("LANG", "C.UTF-8", 1);
            ::setenv("PS1", "\\u@pentool:\\w# ", 1);
            ::execl("/bin/sh", "sh", "-i", static_cast<char*>(nullptr));
            ::execl("/bin/bash", "bash", "-i", static_cast<char*>(nullptr));
            ::_exit(127);
        }
        int flags = ::fcntl(master, F_GETFL, 0);
        if (flags >= 0) ::fcntl(master, F_SETFL, flags | O_NONBLOCK);
        ptyFd = master;
        ptyPid = pid;
        info.GetReturnValue().Set(true);
    }
    catch (const std::exception& e)
    {
        info.GetReturnValue().ThrowInternalError(e.what());
    }
}

void JSShell::ptyWrite(JQFunctionInfo& info)
{
    try
    {
        ASSERT(info.Length() == 1);
        std::string data = JQString(info.GetContext(), info[0]).getString();
        std::lock_guard<std::mutex> lock(ptyMutex);
        if (ptyFd < 0) throw std::runtime_error("终端未启动");
        size_t offset = 0;
        while (offset < data.size())
        {
            ssize_t written = ::write(ptyFd, data.data() + offset, data.size() - offset);
            if (written > 0)
            {
                offset += static_cast<size_t>(written);
                continue;
            }
            if (written < 0 && (errno == EINTR)) continue;
            if (written < 0 && (errno == EAGAIN || errno == EWOULDBLOCK))
            {
                ::usleep(5 * 1000);
                continue;
            }
            break;
        }
        info.GetReturnValue().Set(true);
    }
    catch (const std::exception& e)
    {
        info.GetReturnValue().ThrowInternalError(e.what());
    }
}

void JSShell::ptyRead(JQFunctionInfo& info)
{
    try
    {
        std::lock_guard<std::mutex> lock(ptyMutex);
        std::string output;
        if (ptyFd >= 0)
        {
            char buffer[4096];
            for (int i = 0; i < 16; ++i)
            {
                ssize_t got = ::read(ptyFd, buffer, sizeof(buffer));
                if (got > 0)
                {
                    output.append(buffer, static_cast<size_t>(got));
                    continue;
                }
                if (got < 0 && errno == EINTR) continue;
                break;
            }
        }
        info.GetReturnValue().Set(output);
    }
    catch (const std::exception& e)
    {
        info.GetReturnValue().ThrowInternalError(e.what());
    }
}

void JSShell::ptyAlive(JQFunctionInfo& info)
{
    try
    {
        std::lock_guard<std::mutex> lock(ptyMutex);
        if (ptyPid <= 0)
        {
            info.GetReturnValue().Set(false);
            return;
        }
        int status = 0;
        pid_t ret = ::waitpid(ptyPid, &status, WNOHANG);
        if (ret == ptyPid || ret < 0)
        {
            ptyPid = -1;
            info.GetReturnValue().Set(false);
            return;
        }
        info.GetReturnValue().Set(true);
    }
    catch (const std::exception& e)
    {
        info.GetReturnValue().ThrowInternalError(e.what());
    }
}

void JSShell::ptyStop(JQFunctionInfo& info)
{
    try
    {
        std::lock_guard<std::mutex> lock(ptyMutex);
        stopPtySession(ptyFd, ptyPid);
        info.GetReturnValue().Set(true);
    }
    catch (const std::exception& e)
    {
        info.GetReturnValue().ThrowInternalError(e.what());
    }
}

JSValue createShell(JQModuleEnv* env)
{
    JQFunctionTemplateRef tpl = JQFunctionTemplate::New(env, "Shell");
    tpl->InstanceTemplate()->setObjectCreator([]() {
        return new JSShell();
    });

    tpl->SetProtoMethod("initialize", &JSShell::initialize);
    tpl->SetProtoMethodPromise("exec", &JSShell::exec);
    tpl->SetProtoMethodPromise("list", &JSShell::list);
    tpl->SetProtoMethodPromise("stat", &JSShell::stat);
    tpl->SetProtoMethodPromise("mkdir", &JSShell::mkdir);
    tpl->SetProtoMethodPromise("remove", &JSShell::removePath);
    tpl->SetProtoMethodPromise("rename", &JSShell::rename);
    tpl->SetProtoMethodPromise("copy", &JSShell::copy);
    tpl->SetProtoMethodPromise("readText", &JSShell::readText);
    tpl->SetProtoMethodPromise("writeText", &JSShell::writeText);
    tpl->SetProtoMethodPromise("exists", &JSShell::exists);
    tpl->SetProtoMethod("ptyStart", &JSShell::ptyStart);
    tpl->SetProtoMethod("ptyWrite", &JSShell::ptyWrite);
    tpl->SetProtoMethod("ptyRead", &JSShell::ptyRead);
    tpl->SetProtoMethod("ptyAlive", &JSShell::ptyAlive);
    tpl->SetProtoMethod("ptyStop", &JSShell::ptyStop);

    JSShell::InitTpl(tpl);
    return tpl->CallConstructor();
}
