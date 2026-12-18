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

#include "Player.hpp"

#include <algorithm>
#include <cerrno>
#include <cstdio>
#include <cstring>
#include <fcntl.h>
#include <signal.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>
#include <vector>

namespace
{
const char* kUserAgent = "Mozilla/5.0 (X11; Linux armv7l) AppleWebKit/537.36";
const char* kReferer = "https://www.bilibili.com/";

bool isRemote(const std::string& url)
{
    return url.rfind("http://", 0) == 0 || url.rfind("https://", 0) == 0;
}

std::string findBinary(const std::vector<std::string>& candidates)
{
    for (const auto& path : candidates)
    {
        if (::access(path.c_str(), X_OK) == 0) return path;
    }
    return std::string();
}

std::string findFfmpeg()
{
    return findBinary({"/usr/bin/ffmpeg", "/bin/ffmpeg", "/usr/local/bin/ffmpeg"});
}

std::string findAplay()
{
    return findBinary({"/usr/bin/aplay", "/bin/aplay", "/usr/local/bin/aplay"});
}

pid_t spawnProcess(const std::vector<std::string>& args, int dupFd, int dupTo)
{
    pid_t pid = ::fork();
    if (pid < 0) return -1;
    if (pid == 0)
    {
        // 独立进程组，暂停/停止时可以整组发信号
        ::setpgid(0, 0);
        if (dupFd >= 0)
        {
            ::dup2(dupFd, dupTo);
        }
        int devnull = ::open("/dev/null", O_RDWR);
        if (devnull >= 0)
        {
            ::dup2(devnull, STDERR_FILENO);
            if (devnull > STDERR_FILENO) ::close(devnull);
        }
        ::signal(SIGPIPE, SIG_DFL);

        std::vector<char*> argv;
        argv.reserve(args.size() + 1);
        for (const auto& item : args)
        {
            argv.push_back(const_cast<char*>(item.c_str()));
        }
        argv.push_back(nullptr);
        ::execv(argv[0], argv.data());
        _exit(127);
    }
    ::setpgid(pid, pid);
    return pid;
}

void terminateGroup(pid_t pid)
{
    if (pid <= 0) return;
    ::kill(-pid, SIGKILL);
    ::kill(pid, SIGKILL);
    int status = 0;
    while (::waitpid(pid, &status, 0) < 0 && errno == EINTR)
    {
    }
}

void signalGroup(pid_t pid, int sig)
{
    if (pid <= 0) return;
    ::kill(-pid, sig);
    ::kill(pid, sig);
}
} // namespace

PlayerCore::PlayerCore() {}

PlayerCore::~PlayerCore()
{
    detach();
}

void PlayerCore::secondsArg(int64_t ms, char* out, size_t size)
{
    if (ms < 0) ms = 0;
    ::snprintf(out, size, "%lld.%03lld",
               static_cast<long long>(ms / 1000),
               static_cast<long long>(ms % 1000));
}

bool PlayerCore::attach(uint8_t* buffer, size_t size, int width, int height)
{
    if (buffer == nullptr || width <= 0 || height <= 0) return false;
    const size_t need = static_cast<size_t>(width) * static_cast<size_t>(height) * 4u;
    if (size < need) return false;
    // 播放中换缓冲会让读线程踩到已释放的内存，直接拒绝
    if (playing || paused) return false;

    std::lock_guard<std::mutex> lock(mutex);
    frameBuffer = buffer;
    frameBytes = need;
    frameWidth = width;
    frameHeight = height;
    std::memset(frameBuffer, 0, frameBytes);
    return true;
}

void PlayerCore::detach()
{
    stopProcesses(false);
    std::lock_guard<std::mutex> lock(mutex);
    frameBuffer = nullptr;
    frameBytes = 0;
    frameWidth = 0;
    frameHeight = 0;
    frames = 0;
    eof = false;
    playing = false;
    paused = false;
}

bool PlayerCore::open(const std::string& videoUrl, const std::string& audioUrl,
                      int64_t startMs, int64_t durationMs, int fps)
{
    stopProcesses(true);

    if (videoUrl.empty() && audioUrl.empty()) return false;

    std::string ffmpeg = findFfmpeg();
    if (ffmpeg.empty())
    {
        std::lock_guard<std::mutex> lock(mutex);
        lastError = "未找到 /usr/bin/ffmpeg";
        return false;
    }

    {
        std::lock_guard<std::mutex> lock(mutex);
        videoSource = videoUrl;
        audioSource = audioUrl;
        startPosition = std::max<int64_t>(0, startMs);
        mediaDuration = std::max<int64_t>(0, durationMs);
        frameRate = fps > 0 ? fps : 24;
        lastError.clear();
    }

    eof = false;
    stopping = false;
    frames = 0;

    if (!videoUrl.empty())
    {
        if (!startVideo(startPosition))
        {
            std::lock_guard<std::mutex> lock(mutex);
            if (lastError.empty()) lastError = "启动视频解码失败";
            return false;
        }
    }
    if (!audioSource.empty())
    {
        if (!startAudio(startPosition) && videoUrl.empty())
        {
            std::lock_guard<std::mutex> lock(mutex);
            if (lastError.empty()) lastError = "启动音频解码失败";
            return false;
        }
    }

    basePositionMs = startPosition;
    resumeAt = std::chrono::steady_clock::now();
    playing = true;
    paused = false;
    return true;
}

bool PlayerCore::startVideo(int64_t startMs)
{
    int width = 0;
    int height = 0;
    int fps = 24;
    std::string source;
    {
        std::lock_guard<std::mutex> lock(mutex);
        width = frameWidth;
        height = frameHeight;
        fps = frameRate;
        source = videoSource;
    }
    if (width <= 0 || height <= 0 || source.empty()) return false;

    std::string ffmpeg = findFfmpeg();
    if (ffmpeg.empty())
    {
        std::lock_guard<std::mutex> lock(mutex);
        lastError = "未找到 /usr/bin/ffmpeg";
        return false;
    }

    char ss[32];
    secondsArg(startMs, ss, sizeof(ss));
    char filter[192];
    ::snprintf(filter, sizeof(filter),
               "scale=%d:%d:force_original_aspect_ratio=decrease,"
               "pad=%d:%d:(ow-iw)/2:(oh-ih)/2:color=black",
               width, height, width, height);

    std::vector<std::string> args = {
        ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin",
        "-re",
        "-ss", ss,
    };
    if (isRemote(source))
    {
        args.push_back("-user_agent");
        args.push_back(kUserAgent);
        args.push_back("-referer");
        args.push_back(kReferer);
    }
    args.push_back("-i");
    args.push_back(source);
    args.push_back("-an");
    args.push_back("-sn");
    args.push_back("-dn");
    args.push_back("-vf");
    args.push_back(filter);
    args.push_back("-r");
    args.push_back(std::to_string(fps));
    args.push_back("-pix_fmt");
    args.push_back("bgra");
    args.push_back("-f");
    args.push_back("rawvideo");
    args.push_back("pipe:1");

    int fds[2];
    if (::pipe(fds) != 0)
    {
        std::lock_guard<std::mutex> lock(mutex);
        lastError = "创建视频管道失败";
        return false;
    }

    pid_t pid = spawnProcess(args, fds[1], STDOUT_FILENO);
    ::close(fds[1]);
    if (pid <= 0)
    {
        ::close(fds[0]);
        std::lock_guard<std::mutex> lock(mutex);
        lastError = "启动 ffmpeg 失败";
        return false;
    }

    videoPid = pid;
    videoFd = fds[0];

    videoThread = std::thread([this]() {
        std::vector<uint8_t> temp(frameBytes > 0 ? frameBytes : 1);
        size_t filled = 0;
        while (!stopping)
        {
            ssize_t got = ::read(videoFd, temp.data() + filled, frameBytes - filled);
            if (got <= 0) break;
            filled += static_cast<size_t>(got);
            if (filled < frameBytes) continue;

            {
                std::lock_guard<std::mutex> lock(mutex);
                if (frameBuffer != nullptr && frameBytes > 0)
                {
                    std::memcpy(frameBuffer, temp.data(), frameBytes);
                }
            }
            frames.fetch_add(1);
            filled = 0;
        }

        if (videoFd >= 0)
        {
            ::close(videoFd);
            videoFd = -1;
        }
        if (!stopping)
        {
            // 结束时报一个稳定的最终位置，避免进度条跳回起点
            int64_t elapsed = std::chrono::duration_cast<std::chrono::milliseconds>(
                std::chrono::steady_clock::now() - resumeAt).count();
            int64_t finalPosition = basePositionMs.load() + elapsed;
            if (mediaDuration > 0 && finalPosition > mediaDuration) finalPosition = mediaDuration;
            basePositionMs = finalPosition;
            eof = true;
            playing = false;
        }
    });
    return true;
}

bool PlayerCore::startAudio(int64_t startMs)
{
    std::string source;
    {
        std::lock_guard<std::mutex> lock(mutex);
        source = audioSource;
    }
    if (source.empty())
    {
        std::lock_guard<std::mutex> lock(mutex);
        if (lastError.empty()) lastError = "音频源为空";
        return false;
    }
    std::string ffmpeg = findFfmpeg();
    if (ffmpeg.empty())
    {
        std::lock_guard<std::mutex> lock(mutex);
        if (lastError.empty()) lastError = "未找到 /usr/bin/ffmpeg";
        return false;
    }

    // A6P 硬件实测 44100Hz/2ch 可直接打开，优先 44100；tinyalsa 不可用时再回落 aplay
    const bool useTinyAlsa = audioOut.open(44100, 2);
    const int rate = useTinyAlsa ? audioOut.rate() : 44100;
    const int channels = 2;

    char ss[32];
    secondsArg(startMs, ss, sizeof(ss));

    std::vector<std::string> decodeArgs = {
        ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin",
        "-ss", ss,
    };
    if (isRemote(source))
    {
        decodeArgs.push_back("-user_agent");
        decodeArgs.push_back(kUserAgent);
        decodeArgs.push_back("-referer");
        decodeArgs.push_back(kReferer);
    }
    decodeArgs.push_back("-i");
    decodeArgs.push_back(source);
    decodeArgs.push_back("-vn");
    decodeArgs.push_back("-ac");
    decodeArgs.push_back(std::to_string(channels));
    decodeArgs.push_back("-ar");
    decodeArgs.push_back(std::to_string(rate));
    decodeArgs.push_back("-f");
    decodeArgs.push_back("s16le");
    decodeArgs.push_back("pipe:1");

    int fds[2];
    if (::pipe(fds) != 0)
    {
        audioOut.close();
        std::lock_guard<std::mutex> lock(mutex);
        if (lastError.empty()) lastError = "创建音频管道失败";
        return false;
    }

    pid_t decoder = spawnProcess(decodeArgs, fds[1], STDOUT_FILENO);
    ::close(fds[1]);

    if (useTinyAlsa)
    {
        if (decoder <= 0)
        {
            ::close(fds[0]);
            audioOut.close();
            std::lock_guard<std::mutex> lock(mutex);
            if (lastError.empty()) lastError = "启动音频解码进程失败";
            return false;
        }
        audioFfmpegPid = decoder;
        audioSinkPid = -1;
        audioFd = fds[0];

        audioThread = std::thread([this, channels, rate]() {
            std::vector<uint8_t> buffer(32768);
            size_t filled = 0;
            const size_t frameBytes = static_cast<size_t>(channels) * 2u;
            while (!stopping)
            {
                ssize_t got = ::read(audioFd, buffer.data() + filled, buffer.size() - filled);
                if (got <= 0) break;
                filled += static_cast<size_t>(got);
                size_t frames = frameBytes > 0 ? filled / frameBytes : 0;
                if (frames == 0) continue;
                const int written = audioOut.write(
                    reinterpret_cast<const int16_t*>(buffer.data()), static_cast<int>(frames));
                if (written < 0)
                {
                    std::lock_guard<std::mutex> lock(mutex);
                    if (lastError.empty()) lastError = audioOut.error().empty() ? "写入声卡失败" : audioOut.error();
                    break;
                }
                size_t consumed = frames * frameBytes;
                if (consumed < filled)
                {
                    std::memmove(buffer.data(), buffer.data() + consumed, filled - consumed);
                }
                filled -= consumed;
            }
            (void)rate;
            if (audioFd >= 0)
            {
                ::close(audioFd);
                audioFd = -1;
            }
            audioOut.close();
            if (!stopping)
            {
                int64_t elapsed = std::chrono::duration_cast<std::chrono::milliseconds>(
                    std::chrono::steady_clock::now() - resumeAt).count();
                int64_t finalPosition = basePositionMs.load() + elapsed;
                if (mediaDuration > 0 && finalPosition > mediaDuration) finalPosition = mediaDuration;
                basePositionMs = finalPosition;
                eof = true;
                playing = false;
                paused = false;
            }
        });
        return true;
    }

    // 回落：ffmpeg -> aplay，显式依次尝试 plughw/hw/default（A6P 的 default 设备打不开）
    const std::string alsaError = audioOut.error();
    std::string aplay = findAplay();
    if (aplay.empty())
    {
        if (decoder > 0) terminateGroup(decoder);
        ::close(fds[0]);
        std::lock_guard<std::mutex> lock(mutex);
        if (lastError.empty())
        {
            lastError = alsaError.empty() ? "音频输出不可用（tinyalsa 与 aplay 均不可用）"
                                          : ("音频输出不可用：" + alsaError);
        }
        return false;
    }

    std::string rateText = std::to_string(rate);
    std::string channelText = std::to_string(channels);
    std::string sinkCommand =
        aplay + " -q -D plughw:0,0 -f S16_LE -c " + channelText + " -r " + rateText +
        " || " + aplay + " -q -D hw:0,0 -f S16_LE -c " + channelText + " -r " + rateText +
        " || " + aplay + " -q -f S16_LE -c " + channelText + " -r " + rateText;
    std::vector<std::string> sinkArgs = {"/bin/sh", "-c", sinkCommand};
    pid_t sink = spawnProcess(sinkArgs, fds[0], STDIN_FILENO);
    ::close(fds[0]);

    if (decoder <= 0 || sink <= 0)
    {
        terminateGroup(decoder);
        terminateGroup(sink);
        std::lock_guard<std::mutex> lock(mutex);
        if (lastError.empty()) lastError = "启动音频播放进程失败";
        return false;
    }

    audioFfmpegPid = decoder;
    audioSinkPid = sink;

    audioThread = std::thread([this, decoder, sink]() {
        int status = 0;
        ::waitpid(decoder, &status, 0);
        ::waitpid(sink, &status, 0);
        if (!stopping)
        {
            int64_t elapsed = std::chrono::duration_cast<std::chrono::milliseconds>(
                std::chrono::steady_clock::now() - resumeAt).count();
            int64_t finalPosition = basePositionMs.load() + elapsed;
            if (mediaDuration > 0 && finalPosition > mediaDuration) finalPosition = mediaDuration;
            basePositionMs = finalPosition;
            eof = true;
            playing = false;
            paused = false;
        }
    });
    return true;
}

bool PlayerCore::pause()
{
    if (!playing && paused) return true;
    int64_t now = positionMs();
    signalGroup(videoPid, SIGSTOP);
    signalGroup(audioFfmpegPid, SIGSTOP);
    signalGroup(audioSinkPid, SIGSTOP);
    basePositionMs = now;
    paused = true;
    playing = false;
    return true;
}

bool PlayerCore::resume()
{
    if (!paused) return playing;
    signalGroup(videoPid, SIGCONT);
    signalGroup(audioFfmpegPid, SIGCONT);
    signalGroup(audioSinkPid, SIGCONT);
    resumeAt = std::chrono::steady_clock::now();
    paused = false;
    playing = true;
    return true;
}

bool PlayerCore::control(const std::string& action, double value)
{
    if (action == "pause") return pause();
    if (action == "resume" || action == "play") return resume();
    if (action == "stop")
    {
        stopProcesses(true);
        basePositionMs = 0;
        playing = false;
        paused = false;
        eof = false;
        return true;
    }
    if (action == "seek")
    {
        int64_t target = static_cast<int64_t>(value);
        if (target < 0) target = 0;
        bool wasPaused = paused;
        bool hasVideo = false;
        bool hasAudio = false;
        {
            std::lock_guard<std::mutex> lock(mutex);
            hasVideo = !videoSource.empty();
            hasAudio = !audioSource.empty();
        }

        stopProcesses(true);
        stopping = false;
        eof = false;
        frames = 0;

        {
            std::lock_guard<std::mutex> lock(mutex);
            startPosition = target;
        }
        if (hasVideo && !startVideo(target)) return false;
        if (hasAudio && !startAudio(target) && !hasVideo) return false;
        if (!hasVideo && !hasAudio) return false;

        basePositionMs = target;
        resumeAt = std::chrono::steady_clock::now();
        playing = true;
        paused = false;
        if (wasPaused) pause();
        return true;
    }
    return false;
}

void PlayerCore::stopProcesses(bool keepBuffer)
{
    stopping = true;

    terminateGroup(videoPid);
    terminateGroup(audioFfmpegPid);
    terminateGroup(audioSinkPid);

    videoPid = -1;
    audioFfmpegPid = -1;
    audioSinkPid = -1;

    joinWorkers();
    stopping = false;
    audioOut.close();

    if (!keepBuffer)
    {
        frames = 0;
    }
}

void PlayerCore::joinWorkers()
{
    if (videoThread.joinable()) videoThread.join();
    if (audioThread.joinable()) audioThread.join();
    if (videoFd >= 0)
    {
        ::close(videoFd);
        videoFd = -1;
    }
    if (audioFd >= 0)
    {
        ::close(audioFd);
        audioFd = -1;
    }
}

int64_t PlayerCore::positionMs() const
{
    if (eof && mediaDuration > 0)
    {
        return mediaDuration;
    }
    if (!playing)
    {
        return basePositionMs;
    }
    auto now = std::chrono::steady_clock::now();
    int64_t elapsed = std::chrono::duration_cast<std::chrono::milliseconds>(now - resumeAt).count();
    int64_t value = basePositionMs + elapsed;
    int64_t duration = mediaDuration;
    if (duration > 0 && value > duration) value = duration;
    return value;
}

int64_t PlayerCore::durationMs() const
{
    return mediaDuration;
}

bool PlayerCore::isPlaying() const
{
    return playing;
}

bool PlayerCore::isPaused() const
{
    return paused;
}

bool PlayerCore::isEof() const
{
    return eof;
}

std::string PlayerCore::error() const
{
    std::lock_guard<std::mutex> lock(mutex);
    return lastError;
}

uint64_t PlayerCore::frameCount() const
{
    return frames.load();
}

int PlayerCore::width() const
{
    return frameWidth;
}

int PlayerCore::height() const
{
    return frameHeight;
}
