#include "AudioOut.hpp"

#include <algorithm>
#include <cstdio>
#include <dirent.h>
#include <vector>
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
    if (preferredRate <= 0) preferredRate = 44100;

    struct CardDev
    {
        unsigned int card;
        unsigned int dev;
    };
    std::vector<CardDev> devices;
    auto addDevice = [&devices](unsigned int card, unsigned int dev) {
        for (const auto& item : devices)
        {
            if (item.card == card && item.dev == dev) return;
        }
        devices.push_back({card, dev});
    };

    // 扫描 /dev/snd，避免写死声卡号（A6P 扬声器为 card0，Type-C 耳机可能是 card1+）
    DIR* dir = ::opendir("/dev/snd");
    if (dir != nullptr)
    {
        struct dirent* entry = nullptr;
        while ((entry = ::readdir(dir)) != nullptr)
        {
            unsigned int card = 0;
            unsigned int dev = 0;
            char tail = 0;
            if (::sscanf(entry->d_name, "pcmC%uD%up%c", &card, &dev, &tail) == 2)
            {
                addDevice(card, dev);
            }
        }
        ::closedir(dir);
    }
    addDevice(0, 0);
    addDevice(1, 0);
    addDevice(0, 1);
    std::sort(devices.begin(), devices.end(), [](const CardDev& a, const CardDev& b) {
        if (a.card != b.card) return a.card < b.card;
        return a.dev < b.dev;
    });

    const unsigned int rateCandidates[6] = {
        static_cast<unsigned int>(preferredRate), 44100u, 48000u, 32000u, 22050u, 16000u};
    static const unsigned int periodSizes[5] = {1024u, 512u, 480u, 960u, 256u};
    static const unsigned int periodCounts[3] = {4u, 2u, 8u};

    auto clampValue = [](unsigned int value, unsigned int lo, unsigned int hi) {
        if (lo > 0 && hi >= lo && value < lo) return lo;
        if (lo > 0 && hi >= lo && value > hi) return hi;
        return value;
    };

    for (const auto& target : devices)
    {
        char node[48];
        ::snprintf(node, sizeof(node), "/dev/snd/pcmC%uD%up", target.card, target.dev);
        if (::access(node, R_OK | W_OK) != 0) continue;

        unsigned int minCh = 0, maxCh = 0, minRate = 0, maxRate = 0;
        unsigned int minPs = 0, maxPs = 0, minPc = 0, maxPc = 0;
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
                    minRate = gTa.paramsMin(params, kParamRate);
                    maxRate = gTa.paramsMax(params, kParamRate);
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

        std::vector<unsigned int> channelsList;
        for (int variant = 0; variant < 2; ++variant)
        {
            unsigned int value = variant == 0 ? static_cast<unsigned int>(channels) : 1u;
            if (variant == 1 && channels == 1) continue;
            if (minCh > 0 && maxCh >= minCh && (value < minCh || value > maxCh)) continue;
            if (std::find(channelsList.begin(), channelsList.end(), value) == channelsList.end())
                channelsList.push_back(value);
        }
        if (channelsList.empty()) channelsList.push_back(static_cast<unsigned int>(channels));

        std::vector<unsigned int> formats;
        if (allowS16) formats.push_back(kFmtS16);
        if (allowS32) formats.push_back(kFmtS32);
        if (formats.empty()) formats.push_back(kFmtS16);

        std::vector<unsigned int> rates;
        for (unsigned int candidate : rateCandidates)
        {
            unsigned int value = clampValue(candidate, minRate, maxRate);
            if (std::find(rates.begin(), rates.end(), value) == rates.end())
                rates.push_back(value);
        }

        std::vector<unsigned int> psList;
        for (unsigned int candidate : periodSizes)
        {
            unsigned int value = clampValue(candidate, minPs, maxPs);
            if (value > 0 && std::find(psList.begin(), psList.end(), value) == psList.end())
                psList.push_back(value);
        }
        std::vector<unsigned int> pcList;
        for (unsigned int candidate : periodCounts)
        {
            unsigned int value = clampValue(candidate, minPc, maxPc);
            if (value > 0 && std::find(pcList.begin(), pcList.end(), value) == pcList.end())
                pcList.push_back(value);
        }

        for (unsigned int rate : rates)
        {
            for (unsigned int hwCh : channelsList)
            {
                for (unsigned int fmt : formats)
                {
                    for (int layout = 0; layout < 2 && pcm == nullptr; ++layout)
                    {
                        for (unsigned int ps : psList)
                        {
                            if (pcm != nullptr) break;
                            for (unsigned int pc : pcList)
                            {
                                unsigned char cfg[96];
                                fillConfig(cfg, sizeof(cfg), layout, hwCh, rate, ps, pc, fmt);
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
                                hwFormat = fmt == kFmtS32 ? 1 : 0;
                                lastError.clear();
                                break;
                            }
                        }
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
