// Pentool WebUI：在设备局域网端口（默认 7890）提供简化版应用。
// 使用共享 AI 实例，网页对话与设备端 AI 助手共用同一份 JSON 会话与设置。

#pragma once

#include <atomic>
#include <mutex>
#include <string>
#include <thread>

class WebUIServer
{
public:
    WebUIServer();
    ~WebUIServer();

    bool start(int port, const std::string& version, int& actualPort, std::string& url, std::string& error);
    void stop();

    bool running() const;
    int port() const;
    std::string url() const;

private:
    void loop();
    void handleClient(int fd);
    void respond(int fd, int code, const std::string& status, const std::string& type,
                 const std::string& body, bool cors = true);
    void respondJson(int fd, const std::string& body, int code = 200);
    void handleApi(int fd, const std::string& method, const std::string& path, const std::string& body);

    std::atomic<bool> active{false};
    std::atomic<int> listenFd{-1};
    int boundPort = 0;
    std::string webUrl;
    std::string appVersion;
    std::thread worker;
    mutable std::mutex mutex;
    std::mutex aiOpMutex;
};
