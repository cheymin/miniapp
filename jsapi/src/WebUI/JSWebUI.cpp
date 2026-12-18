#include "JSWebUI.hpp"
#include <Exceptions/AssertFailed.hpp>
#include <stdexcept>

namespace
{
Bson::object statusObject(WebUIServer* server, const std::string& error = std::string())
{
    return Bson::object{
        {"running", server->running()},
        {"port", server->port()},
        {"url", server->url()},
        {"error", error},
    };
}
} // namespace

JSWebUI::JSWebUI() : server(std::make_unique<WebUIServer>()) {}
JSWebUI::~JSWebUI() {}

WebUIServer* JSWebUI::ensure()
{
    std::lock_guard<std::mutex> lock(mutex);
    if (!server) server = std::make_unique<WebUIServer>();
    return server.get();
}

void JSWebUI::start(JQFunctionInfo& info)
{
    try
    {
        ASSERT(info.Length() >= 1);
        JSContext* ctx = info.GetContext();
        int32_t port = 7890;
        if (JS_ToInt32(ctx, &port, info[0]) != 0) port = 7890;
        std::string version = "1.0.0";
        if (info.Length() > 1 && !JS_IsUndefined(info[1]) && !JS_IsNull(info[1]))
            version = JQString(ctx, info[1]).getString();
        int actualPort = 0;
        std::string url;
        std::string error;
        WebUIServer* core = ensure();
        bool ok = core->start(port, version, actualPort, url, error);
        Bson::object result = statusObject(core, error);
        result["ok"] = ok;
        info.GetReturnValue().Set(result);
    }
    catch (const std::exception& e)
    {
        info.GetReturnValue().ThrowInternalError(e.what());
    }
}

void JSWebUI::status(JQFunctionInfo& info)
{
    try
    {
        info.GetReturnValue().Set(statusObject(ensure()));
    }
    catch (const std::exception& e)
    {
        info.GetReturnValue().ThrowInternalError(e.what());
    }
}

void JSWebUI::stop(JQFunctionInfo& info)
{
    try
    {
        ensure()->stop();
        info.GetReturnValue().Set(true);
    }
    catch (const std::exception& e)
    {
        info.GetReturnValue().ThrowInternalError(e.what());
    }
}

JSValue createWebUI(JQModuleEnv* env)
{
    JQFunctionTemplateRef tpl = JQFunctionTemplate::New(env, "WebUI");
    tpl->InstanceTemplate()->setObjectCreator([]() {
        return new JSWebUI();
    });
    tpl->SetProtoMethod("start", &JSWebUI::start);
    tpl->SetProtoMethod("status", &JSWebUI::status);
    tpl->SetProtoMethod("stop", &JSWebUI::stop);
    JSWebUI::InitTpl(tpl);
    return tpl->CallConstructor();
}
