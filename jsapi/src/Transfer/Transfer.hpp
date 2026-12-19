// 局域网文件快传：内置 HTTP 服务。
//
// 仅使用 POSIX socket / pthread，不依赖设备上的 busybox httpd；
// 提供上传、下载、文件列表与网页设置（写回 /userdisk/.cheymin/settings.json）。

#pragma once

#include <atomic>
#include <mutex>
#include <string>
#include <thread>

class TransferServer {
public:
    TransferServer();
    ~TransferServer();

    bool start(int port, const std::string& root, int& actualPort, std::string& url, std::string& error);
    void stop();

    bool running() const;
    int port() const;
    std::string root() const;
    std::string url() const;

    void beginUpload(long long total);
    void updateUpload(long long received);
    void endUpload();
    bool uploading() const;
    long long uploadReceived() const;
    long long uploadTotal() const;

private:
    void loop();
    void handleClient(int fd);
    void respond(int fd, int code, const std::string& status, const std::string& type,
                 const std::string& body, bool download = false, const std::string& filename = "");
    void serveFile(int fd, const std::string& path);
    void serveList(int fd);
    void serveSettings(int fd);
    void saveSettings(int fd, const std::string& body);
    void handleUpload(int fd, const std::string& contentType, const std::string& body);

    std::atomic<bool> active{false};
    std::atomic<int> listenFd{-1};
    std::atomic<int> clientFd{-1};
    std::atomic<bool> uploadActive{false};
    std::atomic<long long> uploadReceivedBytes{0};
    std::atomic<long long> uploadTotalBytes{0};
    int boundPort = 0;
    std::string shareRoot;
    std::string shareUrl;
    std::thread worker;
    mutable std::mutex mutex;
};
