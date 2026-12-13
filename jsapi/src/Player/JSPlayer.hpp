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

#pragma once

#include "Player.hpp"
#include <jqutil_v2/jqutil.h>
#include <memory>
#include <mutex>

using namespace JQUTIL_NS;

// JS 侧入口：
//   const player = new Player()
//   player.attach(imageData.data.buffer, w, h)
//   player.open(videoUrl, audioUrl, startMs, durationMs, fps)
//   player.control('pause' | 'resume' | 'seek' | 'stop', value)
//   player.info() -> { position, duration, playing, paused, eof, frames, width, height, error }
//   player.frameSeq() -> 已写入画布的帧序号
//   player.detach()
class JSPlayer : public JQPublishObject
{
private:
    std::unique_ptr<PlayerCore> core;
    std::mutex mutex;

    PlayerCore* ensure();

public:
    JSPlayer();
    ~JSPlayer();

    void attach(JQFunctionInfo& info);
    void open(JQFunctionInfo& info);
    void control(JQFunctionInfo& info);
    void info(JQFunctionInfo& info);
    void frameSeq(JQFunctionInfo& info);
    void detach(JQFunctionInfo& info);
};

JSValue createPlayer(JQModuleEnv* env);
