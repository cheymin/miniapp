// 设备音频输出：直接走 libtinyalsa（与开源 bili 客户端一致）。
//
// A6 系列的音频栈绕过 alsa-lib 的 default 设备，aplay 会打不开；这里直接
// pcm_open(card, dev, PCM_OUT) 写 S16/S32 PCM，并读取系统音量共享内存做软件增益。

#pragma once

#include <cstdint>
#include <string>
#include <vector>

class AudioOut
{
public:
    AudioOut();
    ~AudioOut();

    bool open(int preferredRate, int channels);
    void close();
    bool isOpen() const { return pcm != nullptr; }
    int rate() const { return sampleRate; }
    int channels() const { return channelCount; }
    const std::string& error() const { return lastError; }

    // 写入交错 PCM（s16le），返回写入帧数，负数表示失败
    int write(const int16_t* data, int frames);

private:
    void refreshVolume();

    void* pcm = nullptr;
    int sampleRate = 0;
    int channelCount = 2;
    int hwChannels = 2;
    int hwFormat = 0; // 0 = S16_LE, 1 = S32_LE

    unsigned int* vctl = nullptr;
    int gain = 256;
    long long lastVolumeCheck = 0;
    std::string lastError;

    std::vector<int16_t> mixBuffer;
    std::vector<int16_t> monoBuffer;
    std::vector<int32_t> s32Buffer;
};
