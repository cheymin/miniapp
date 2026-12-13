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

#include <atomic>
#include <chrono>
#include <cstdint>
#include <mutex>
#include <string>
#include <sys/types.h>
#include <thread>

#include "AudioOut.hpp"

// 播放内核：B 站同款「原生软解 + 画布送帧」结构。
//
// - 视频：/usr/bin/ffmpeg 解码成 BGRA rawvideo，经管道写入 JS 传入的
//   ImageData ArrayBuffer（零拷贝），JS 每帧只需 putImageData。
// - 音频：优先 libtinyalsa 直出（A 系列固件绕开 alsa-lib），失败再回落到
//   ffmpeg -> aplay；暂停/继续用 SIGSTOP/SIGCONT，避免重新起流。
// - 进度以单调时钟为准，暂停时冻结，不依赖解码帧数。
class PlayerCore
{
public:
    PlayerCore();
    ~PlayerCore();

    bool attach(uint8_t* buffer, size_t size, int width, int height);
    void detach();

    bool open(const std::string& videoUrl, const std::string& audioUrl,
              int64_t startMs, int64_t durationMs, int fps);
    bool control(const std::string& action, double value);
    bool pause();
    bool resume();

    int64_t positionMs() const;
    int64_t durationMs() const;
    bool isPlaying() const;
    bool isPaused() const;
    bool isEof() const;
    std::string error() const;
    uint64_t frameCount() const;
    int width() const;
    int height() const;

private:
    void stopProcesses(bool keepBuffer);
    void joinWorkers();
    bool startVideo(int64_t startMs);
    bool startAudio(int64_t startMs);

    mutable std::mutex mutex;

    uint8_t* frameBuffer = nullptr;
    size_t frameBytes = 0;
    int frameWidth = 0;
    int frameHeight = 0;

    std::string videoSource;
    std::string audioSource;
    int64_t startPosition = 0;
    int64_t mediaDuration = 0;
    int frameRate = 24;

    std::atomic<uint64_t> frames{0};
    std::atomic<bool> eof{false};
    std::atomic<bool> playing{false};
    std::atomic<bool> paused{false};
    std::atomic<bool> stopping{false};
    std::atomic<bool> videoReady{false};

    std::string lastError;

    pid_t videoPid = -1;
    pid_t audioFfmpegPid = -1;
    pid_t audioSinkPid = -1;
    int videoFd = -1;
    int audioFd = -1;

    AudioOut audioOut;

    std::thread videoThread;
    std::thread audioThread;

    // 播放时钟
    std::atomic<int64_t> basePositionMs{0};
    std::chrono::steady_clock::time_point resumeAt;

    static void secondsArg(int64_t ms, char* out, size_t size);
};
