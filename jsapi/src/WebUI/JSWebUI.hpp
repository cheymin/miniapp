#pragma once

#include "WebUI.hpp"
#include <jqutil_v2/jqutil.h>
#include <memory>
#include <mutex>

using namespace JQUTIL_NS;

class JSWebUI : public JQPublishObject
{
private:
    std::unique_ptr<WebUIServer> server;
    std::mutex mutex;

    WebUIServer* ensure();

public:
    JSWebUI();
    ~JSWebUI();

    void start(JQFunctionInfo& info);
    void status(JQFunctionInfo& info);
    void stop(JQFunctionInfo& info);
};

JSValue createWebUI(JQModuleEnv* env);
