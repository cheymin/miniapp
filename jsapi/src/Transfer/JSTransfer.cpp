#include "JSTransfer.hpp"
#include <Exceptions/AssertFailed.hpp>
#include <stdexcept>

namespace
{
Bson::object statusObject(TransferServer* server, const std::string& error = std::string())
{
    Bson::object result = {
        {"running", server->running()},
        {"port", server->port()},
        {"url", server->url()},
        {"root", server->root()},
        {"error", error},
        {"uploading", server->uploading()},
        {"uploadReceived", static_cast<double>(server->uploadReceived())},
        {"uploadTotal", static_cast<double>(server->uploadTotal())},
    };
    return result;
}
} // namespace

JSTransfer::JSTransfer() : server(std::make_unique<TransferServer>()) {}

JSTransfer::~JSTransfer() {}

TransferServer* JSTransfer::ensure()
{
    std::lock_guard<std::mutex> lock(mutex);
    if (!server) server = std::make_unique<TransferServer>();
    return server.get();
}

void JSTransfer::start(JQFunctionInfo& info)
{
    try
    {
        ASSERT(info.Length() >= 1);
        JSContext* ctx = info.GetContext();
        int32_t port = 8080;
        if (JS_ToInt32(ctx, &port, info[0]) != 0) port = 8080;
        std::string root;
        if (info.Length() > 1 && !JS_IsUndefined(info[1]) && !JS_IsNull(info[1]))
        {
            root = JQString(ctx, info[1]).getString();
        }
        int actualPort = 0;
        std::string url;
        std::string error;
        TransferServer* core = ensure();
        bool ok = core->start(port, root, actualPort, url, error);
        Bson::object result = statusObject(core, error);
        result["ok"] = ok;
        info.GetReturnValue().Set(result);
    }
    catch (const std::exception& e)
    {
        info.GetReturnValue().ThrowInternalError(e.what());
    }
}

void JSTransfer::status(JQFunctionInfo& info)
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

void JSTransfer::stop(JQFunctionInfo& info)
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

JSValue createTransfer(JQModuleEnv* env)
{
    JQFunctionTemplateRef tpl = JQFunctionTemplate::New(env, "Transfer");
    tpl->InstanceTemplate()->setObjectCreator([]() {
        return new JSTransfer();
    });

    tpl->SetProtoMethod("start", &JSTransfer::start);
    tpl->SetProtoMethod("status", &JSTransfer::status);
    tpl->SetProtoMethod("stop", &JSTransfer::stop);

    JSTransfer::InitTpl(tpl);
    return tpl->CallConstructor();
}
