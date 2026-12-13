#include "AudioOut.hpp"

#include <cstdio>
#include <cstring>
#include <ctime>
#include <dlfcn.h>
#include <sys/ipc.h>
#include <sys/shm.h>
#include <unistd.h>

namespace
{
typedef struct ta_pcm ta_pcm;
typedef struct ta_pcm_params ta_pcm_params;
typedef struct ta_mixer ta_mixer;

typedef ta_pcm* (*ta_open_fn)(unsigned int, unsigned int, unsigned int, void*);
typedef int (*ta_writei_fn)(ta_pcm*, const void*, unsigned int);
typedef int (*ta_close_fn)(ta_pcm*);
typedef unsigned int (*ta_get_u_fn)(const ta_pcm*);
typedef int (*ta_is_ready_fn)(const ta_pcm*);
typedef const char* (*ta_get_err_fn)(const ta_pcm*);
typedef ta_pcm_params* (*ta_params_get_fn)(unsigned int, unsigned int, unsigned int);
typedef void (*ta_params_free_fn)(ta_pcm_params*);
typedef unsigned int (*ta_params_mm_fn)(const ta_pcm_params*, int);
typedef int (*ta_params_fmt_fn)(const ta_pcm_params*, int);

enum
{
    kParamChannels = 5,
    kParamRate = 6,
    kParamPeriodSize = 8,
    kParamPeriods = 10
};

enum
{
    kFmtS16 = 0,
    kFmtS32 = 1
};

struct TaBind
{
    void* lib = nullptr;
    ta_open_fn open = nullptr;
    ta_writei_fn writei = nullptr;
    ta_close_fn close = nullptr;
    ta_get_u_fn getRate = nullptr;
    ta_get_u_fn getChannels = nullptr;
    ta_is_ready_fn isReady = nullptr;
    ta_get_err_fn getError = nullptr;
    ta_params_get_fn paramsGet = nullptr;
    ta_params_free_fn paramsFree = nullptr;
    ta_params_mm_fn paramsMin = nullptr;
    ta_params_mm_fn paramsMax = nullptr;
    ta_params_fmt_fn paramsFormatTest = nullptr;
};

TaBind gTa;

bool loadTinyAlsa()
{
    if (gTa.lib != nullptr) return true;
    gTa.lib = ::dlopen("libtinyalsa.so.2", RTLD_NOW);
    if (gTa.lib == nullptr) gTa.lib = ::dlopen("libtinyalsa.so", RTLD_NOW);
    if (gTa.lib == nullptr) return false;

    gTa.open = reinterpret_cast<ta_open_fn>(::dlsym(gTa.lib, "pcm_open"));
    gTa.writei = reinterpret_cast<ta_writei_fn>(::dlsym(gTa.lib, "pcm_writei"));
    gTa.close = reinterpret_cast<ta_close_fn>(::dlsym(gTa.lib, "pcm_close"));
    gTa.getRate = reinterpret_cast<ta_get_u_fn>(::dlsym(gTa.lib, "pcm_get_rate"));
    gTa.getChannels = reinterpret_cast<ta_get_u_fn>(::dlsym(gTa.lib, "pcm_get_channels"));
    gTa.isReady = reinterpret_cast<ta_is_ready_fn>(::dlsym(gTa.lib, "pcm_is_ready"));
    gTa.getError = reinterpret_cast<ta_get_err_fn>(::dlsym(gTa.lib, "pcm_get_error"));
    gTa.paramsGet = reinterpret_cast<ta_params_get_fn>(::dlsym(gTa.lib, "pcm_params_get"));
    gTa.paramsFree = reinterpret_cast<ta_params_free_fn>(::dlsym(gTa.lib, "pcm_params_free"));
    gTa.paramsMin = reinterpret_cast<ta_params_mm_fn>(::dlsym(gTa.lib, "pcm_params_get_min"));
    gTa.paramsMax = reinterpret_cast<ta_params_mm_fn>(::dlsym(gTa.lib, "pcm_params_get_max"));
    gTa.paramsFormatTest = reinterpret_cast<ta_params_fmt_fn>(::dlsym(gTa.lib, "pcm_params_format_test"));

    if (gTa.open == nullptr || gTa.writei == nullptr || gTa.close == nullptr)
    {
        ::dlclose(gTa.lib);
        gTa = TaBind();
        return false;
    }
    return true;
}

// pcm_config 在 A 系列固件上有两种布局，和 bili 客户端保持一致逐个尝试。
void fillConfig(unsigned char* raw, size_t size, int layout, unsigned int ch, unsigned int rate,
                unsigned int periodSize, unsigned int periods, unsigned int format)
{
    std::memset(raw, 0, size);
    auto set = [raw](int offset, unsigned int value) {
        std::memcpy(raw + offset, &value, 4);
    };
    if (layout == 0)
    {
        set(0, ch);
        set(4, rate);
        set(8, periodSize);
        set(12, periods);
        set(16, format);
    }
    else
    {
        set(0x14, ch);
        set(0x18, rate);
        set(0x1c, periodSize);
        set(0x20, periods);
        set(0x24, format);
    }
}

unsigned int clampValue(unsigned int value, unsigned int lo, unsigned int hi)
{
    if (lo > 0 && value < lo) return lo;
    if (hi > 0 && hi >= lo && value > hi) return hi;
    return value;
}

long long nowMs()
{
    timespec ts;
    ::clock_gettime(CLOCK_MONOTONIC, &ts);
    return static_cast<long long>(ts.tv_sec) * 1000LL + ts.tv_nsec / 1000000LL;
}
} // namespace

AudioOut::AudioOut()
{
    mixBuffer.resize(4800 * 2);
    monoBuffer.resize(4800);
    s32Buffer.resize(4800 * 2);
}

AudioOut::~AudioOut()
{
    close();
}

bool AudioOut::open(int preferredRate, int channels)
{
    close();
    lastError.clear();

    if (!loadTinyAlsa())
    {
        lastError = "libtinyalsa 不可用";
        return false;
    }
    if (channels <= 0) channels = 2;
    if (preferredRate <= 0) preferredRate = 48000;

    struct Card
    {
        unsigned int card;
        unsigned int dev;
    };
    static const Card cards[] = {{0, 0}, {1, 0}, {2, 0}, {0, 1}};

    unsigned int rates[4];
    int rateCount = 0;
    const unsigned int preferred[3] = {
        static_cast<unsigned int>(preferredRate), 48000u, 44100u};
    for (unsigned int value : preferred)
    {
        if (rateCount == 0 || rates[rateCount - 1] != value)
        {
            rates[rateCount++] = value;
            if (rateCount >= 4) break;
        }
    }

    static const unsigned int periodSizes[3] = {1024u, 512u, 480u};
    static const unsigned int periodCounts[2] = {4u, 2u};

    for (const auto& target : cards)
    {
        char node[48];
        ::snprintf(node, sizeof(node), "/dev/snd/pcmC%uD%up", target.card, target.dev);
        if (::access(node, R_OK | W_OK) != 0) continue;

        unsigned int minCh = 0;
        unsigned int maxCh = 0;
        unsigned int minPs = 0;
        unsigned int maxPs = 0;
        unsigned int minPc = 0;
        unsigned int maxPc = 0;
        bool allowS16 = true;
        bool allowS32 = false;
        if (gTa.paramsGet != nullptr && gTa.paramsFree != nullptr)
        {
            ta_pcm_params* params = gTa.paramsGet(target.card, target.dev, 0u);
            if (params != nullptr)
            {
                if (gTa.paramsMin && gTa.paramsMax)
                {
                    minCh = gTa.paramsMin(params, kParamChannels);
                    maxCh = gTa.paramsMax(params, kParamChannels);
                    minPs = gTa.paramsMin(params, kParamPeriodSize);
                    maxPs = gTa.paramsMax(params, kParamPeriodSize);
                    minPc = gTa.paramsMin(params, kParamPeriods);
                    maxPc = gTa.paramsMax(params, kParamPeriods);
                }
                if (gTa.paramsFormatTest != nullptr)
                {
                    allowS16 = gTa.paramsFormatTest(params, kFmtS16) != 0;
                    allowS32 = gTa.paramsFormatTest(params, kFmtS32) != 0;
                }
                gTa.paramsFree(params);
            }
        }

        for (int ri = 0; ri < rateCount; ++ri)
        {
            unsigned int rate = rates[ri];
            for (int channelVariant = 0; channelVariant < 2; ++channelVariant)
            {
                unsigned int hwCh = channelVariant == 0 ? static_cast<unsigned int>(channels) : 1u;
                if (channelVariant == 1 && channels == 1) continue;
                if (minCh > 0 && maxCh >= minCh && (hwCh < minCh || hwCh > maxCh)) continue;

                for (int formatVariant = 0; formatVariant < 2; ++formatVariant)
                {
                    if (formatVariant == 0 && !allowS16) continue;
                    if (formatVariant == 1 && !allowS32) continue;

                    for (int layout = 0; layout < 2; ++layout)
                    {
                        for (unsigned int basePs : periodSizes)
                        {
                            unsigned int ps = clampValue(basePs, minPs, maxPs);
                            for (unsigned int basePc : periodCounts)
                            {
                                unsigned int pc = clampValue(basePc, minPc, maxPc);
                                unsigned char cfg[96];
                                fillConfig(cfg, sizeof(cfg), layout, hwCh, rate, ps, pc,
                                           formatVariant == 0 ? kFmtS16 : kFmtS32);
                                ta_pcm* handle = gTa.open(target.card, target.dev, 0u, cfg);
                                if (handle == nullptr) continue;
                                if (gTa.isReady != nullptr && !gTa.isReady(handle))
                                {
                                    const char* message = gTa.getError ? gTa.getError(handle) : nullptr;
                                    if (message != nullptr && message[0] != '\0') lastError = message;
                                    gTa.close(handle);
                                    continue;
                                }
                                if (gTa.getRate != nullptr && gTa.getChannels != nullptr)
                                {
                                    if (gTa.getRate(handle) != rate || gTa.getChannels(handle) != hwCh)
                                    {
                                        gTa.close(handle);
                                        continue;
                                    }
                                }
                                pcm = handle;
                                sampleRate = static_cast<int>(rate);
                                channelCount = channels;
                                hwChannels = static_cast<int>(hwCh);
                                hwFormat = formatVariant;
                                lastError.clear();
                                break;
                            }
                            if (pcm != nullptr) break;
                        }
                        if (pcm != nullptr) break;
                    }
                    if (pcm != nullptr) break;
                }
                if (pcm != nullptr) break;
            }
            if (pcm != nullptr) break;
        }
        if (pcm != nullptr) break;
    }

    if (pcm == nullptr)
    {
        if (lastError.empty()) lastError = "未找到可用的播放声卡";
        return false;
    }

    // 系统音量共享内存（只读），用于软件增益
    int shmId = ::shmget(static_cast<key_t>(0x7663746c), 24, 0);
    if (shmId >= 0)
    {
        void* ptr = ::shmat(shmId, nullptr, SHM_RDONLY);
        if (ptr != reinterpret_cast<void*>(-1)) vctl = static_cast<unsigned int*>(ptr);
    }
    gain = 256;
    lastVolumeCheck = 0;
    return true;
}

void AudioOut::close()
{
    if (pcm != nullptr && gTa.close != nullptr)
    {
        gTa.close(static_cast<ta_pcm*>(pcm));
    }
    pcm = nullptr;
    sampleRate = 0;
    if (vctl != nullptr)
    {
        ::shmdt(vctl);
        vctl = nullptr;
    }
}

void AudioOut::refreshVolume()
{
    if (vctl == nullptr) return;
    long long now = nowMs();
    if (lastVolumeCheck != 0 && now - lastVolumeCheck < 1000) return;
    lastVolumeCheck = now;

    unsigned int percent = vctl[1]; // 偏移 +4 的 uint32，0..100
    if (percent > 100) percent = 100;
    gain = static_cast<int>((percent * 256) / 100);
}

int AudioOut::write(const int16_t* data, int frames)
{
    if (pcm == nullptr || data == nullptr || frames <= 0) return -1;
    refreshVolume();

    int offset = 0;
    while (offset < frames)
    {
        int chunk = frames - offset;
        if (chunk > 4800) chunk = 4800;
        const int16_t* src = data + static_cast<size_t>(offset) * channelCount;

        const int16_t* out = src;
        if (gain < 256)
        {
            int samples = chunk * channelCount;
            for (int i = 0; i < samples; ++i)
            {
                long value = static_cast<long>(src[i]) * gain / 256;
                if (value > 32767) value = 32767;
                if (value < -32768) value = -32768;
                mixBuffer[i] = static_cast<int16_t>(value);
            }
            out = mixBuffer.data();
        }

        int written = 0;
        if (hwFormat == kFmtS32)
        {
            int samples = chunk * hwChannels;
            if (hwChannels == 1)
            {
                for (int i = 0; i < chunk; ++i)
                {
                    int32_t mixed = (static_cast<int32_t>(out[i * 2]) + out[i * 2 + 1]) / 2;
                    s32Buffer[i] = mixed << 16;
                }
            }
            else
            {
                for (int i = 0; i < samples; ++i)
                {
                    s32Buffer[i] = static_cast<int32_t>(out[i]) << 16;
                }
            }
            written = gTa.writei(static_cast<ta_pcm*>(pcm), s32Buffer.data(),
                                 static_cast<unsigned int>(chunk));
        }
        else if (hwChannels == 1)
        {
            for (int i = 0; i < chunk; ++i)
            {
                monoBuffer[i] = static_cast<int16_t>(
                    (static_cast<int32_t>(out[i * 2]) + out[i * 2 + 1]) / 2);
            }
            written = gTa.writei(static_cast<ta_pcm*>(pcm), monoBuffer.data(),
                                 static_cast<unsigned int>(chunk));
        }
        else
        {
            written = gTa.writei(static_cast<ta_pcm*>(pcm), out,
                                 static_cast<unsigned int>(chunk));
        }

        if (written < 0)
        {
            if (gTa.getError != nullptr)
            {
                const char* message = gTa.getError(static_cast<ta_pcm*>(pcm));
                if (message != nullptr) lastError = message;
            }
            return -1;
        }
        offset += chunk;
    }
    return frames;
}
