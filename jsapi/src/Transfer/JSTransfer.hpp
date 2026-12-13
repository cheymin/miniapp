#pragma once

#include "Transfer.hpp"
#include <jqutil_v2/jqutil.h>
#include <memory>
#include <mutex>

using namespace JQUTIL_NS;

// JS 侧入口：
//   const server = new Transfer()
//   server.start(port, root) -> { running, port, url, root, error }
//   server.status() -> 同上
//   server.stop() -> true
class JSTransfer : public JQPublishObject
{
private:
    std::unique_ptr<TransferServer> server;
    std::mutex mutex;

    TransferServer* ensure();

public:
    JSTransfer();
    ~JSTransfer();

    void start(JQFunctionInfo& info);
    void status(JQFunctionInfo& info);
    void stop(JQFunctionInfo& info);
};

JSValue createTransfer(JQModuleEnv* env);
