// Copyright (C) 2025 Langning Chen
//
// This file is part of miniapp.
//
// miniapp is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// miniapp is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with miniapp.  If not, see <https://www.gnu.org/licenses/>.

#include "JSPlayer.hpp"
#include <Exceptions/AssertFailed.hpp>
#include <stdexcept>

namespace
{
int64_t readInt64(JSContext* ctx, JSValueConst value, int64_t fallback)
{
    int64_t result = fallback;
    if (JS_ToInt64(ctx, &result, value) != 0) return fallback;
    return result;
}

double readDouble(JSContext* ctx, JSValueConst value, double fallback)
{
    double result = fallback;
    if (JS_ToFloat64(ctx, &result, value) != 0) return fallback;
    return result;
}

int32_t readInt32(JSContext* ctx, JSValueConst value, int32_t fallback)
{
    int32_t result = fallback;
    if (JS_ToInt32(ctx, &result, value) != 0) return fallback;
    return result;
}
} // namespace

JSPlayer::JSPlayer() : core(std::make_unique<PlayerCore>()) {}

JSPlayer::~JSPlayer() {}

PlayerCore* JSPlayer::ensure()
{
    std::lock_guard<std::mutex> lock(mutex);
    if (!core) core = std::make_unique<PlayerCore>();
    return core.get();
}

void JSPlayer::attach(JQFunctionInfo& info)
{
    try
    {
        ASSERT(info.Length() >= 3);
        JSContext* ctx = info.GetContext();
        size_t length = 0;
        uint8_t* buffer = JS_GetArrayBuffer(ctx, &length, info[0]);
        if (buffer == nullptr) throw std::runtime_error("attach 需要 ArrayBuffer");
        int32_t width = readInt32(ctx, info[1], 0);
        int32_t height = readInt32(ctx, info[2], 0);
        info.GetReturnValue().Set(ensure()->attach(buffer, length, width, height));
    }
    catch (const std::exception& e)
    {
        info.GetReturnValue().ThrowInternalError(e.what());
    }
}

void JSPlayer::open(JQFunctionInfo& info)
{
    try
    {
        ASSERT(info.Length() >= 1);
        JSContext* ctx = info.GetContext();
        std::string video = JQString(ctx, info[0]).getString();
        std::string audio = info.Length() > 1 ? JQString(ctx, info[1]).getString() : std::string();
        int64_t start = info.Length() > 2 ? readInt64(ctx, info[2], 0) : 0;
        int64_t duration = info.Length() > 3 ? readInt64(ctx, info[3], 0) : 0;
        int32_t fps = info.Length() > 4 ? readInt32(ctx, info[4], 24) : 24;
        info.GetReturnValue().Set(ensure()->open(video, audio, start, duration, fps));
    }
    catch (const std::exception& e)
    {
        info.GetReturnValue().ThrowInternalError(e.what());
    }
}

void JSPlayer::control(JQFunctionInfo& info)
{
    try
    {
        ASSERT(info.Length() >= 1);
        JSContext* ctx = info.GetContext();
        std::string action = JQString(ctx, info[0]).getString();
        double value = info.Length() > 1 ? readDouble(ctx, info[1], 0) : 0;
        info.GetReturnValue().Set(ensure()->control(action, value));
    }
    catch (const std::exception& e)
    {
        info.GetReturnValue().ThrowInternalError(e.what());
    }
}

void JSPlayer::info(JQFunctionInfo& info)
{
    try
    {
        PlayerCore* player = ensure();
        Bson::object result = {
            {"position", static_cast<double>(player->positionMs())},
            {"duration", static_cast<double>(player->durationMs())},
            {"playing", player->isPlaying()},
            {"paused", player->isPaused()},
            {"eof", player->isEof()},
            {"frames", static_cast<double>(player->frameCount())},
            {"width", player->width()},
            {"height", player->height()},
            {"error", player->error()},
        };
        info.GetReturnValue().Set(result);
    }
    catch (const std::exception& e)
    {
        info.GetReturnValue().ThrowInternalError(e.what());
    }
}

void JSPlayer::frameSeq(JQFunctionInfo& info)
{
    try
    {
        info.GetReturnValue().Set(static_cast<double>(ensure()->frameCount()));
    }
    catch (const std::exception& e)
    {
        info.GetReturnValue().ThrowInternalError(e.what());
    }
}

void JSPlayer::detach(JQFunctionInfo& info)
{
    try
    {
        ensure()->detach();
        info.GetReturnValue().Set(true);
    }
    catch (const std::exception& e)
    {
        info.GetReturnValue().ThrowInternalError(e.what());
    }
}

JSValue createPlayer(JQModuleEnv* env)
{
    JQFunctionTemplateRef tpl = JQFunctionTemplate::New(env, "Player");
    tpl->InstanceTemplate()->setObjectCreator([]() {
        return new JSPlayer();
    });

    tpl->SetProtoMethod("attach", &JSPlayer::attach);
    tpl->SetProtoMethod("open", &JSPlayer::open);
    tpl->SetProtoMethod("control", &JSPlayer::control);
    tpl->SetProtoMethod("info", &JSPlayer::info);
    tpl->SetProtoMethod("frameSeq", &JSPlayer::frameSeq);
    tpl->SetProtoMethod("detach", &JSPlayer::detach);

    JSPlayer::InitTpl(tpl);
    return tpl->CallConstructor();
}
