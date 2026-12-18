#pragma once

#include "Shell.hpp"
#include <jqutil_v2/jqutil.h>
#include <memory>
#include <mutex>
#include <sys/types.h>

using namespace JQUTIL_NS;

class JSShell : public JQPublishObject
{
private:
    std::unique_ptr<Shell> shell;
    std::mutex mutex;
    int ptyFd = -1;
    pid_t ptyPid = -1;
    std::mutex ptyMutex;

    void ensure();

public:
    JSShell();
    ~JSShell();

    void initialize(JQFunctionInfo& info);
    void exec(JQAsyncInfo& info);

    void list(JQAsyncInfo& info);
    void stat(JQAsyncInfo& info);
    void mkdir(JQAsyncInfo& info);
    void removePath(JQAsyncInfo& info);
    void rename(JQAsyncInfo& info);
    void copy(JQAsyncInfo& info);
    void readText(JQAsyncInfo& info);
    void writeText(JQAsyncInfo& info);
    void exists(JQAsyncInfo& info);

    // 交互式 PTY 会话
    void ptyStart(JQFunctionInfo& info);
    void ptyWrite(JQFunctionInfo& info);
    void ptyRead(JQFunctionInfo& info);
    void ptyAlive(JQFunctionInfo& info);
    void ptyStop(JQFunctionInfo& info);
};

JSValue createShell(JQModuleEnv* env);
