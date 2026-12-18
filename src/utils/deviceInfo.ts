// 设备状态读取：供设置页「状态与信息」和首页状态行使用。
// 全部走 Shell，命令本身带重定向与短超时兜底，避免拖慢页面。

import { exec } from './nativeShell';
import { withTimeout } from './async';

export interface DeviceStatus {
    deviceId: string;
    ip: string;
    model: string;
    system: string;
    battery: number;
    storageFreeMb: number;
    storageTotalMb: number;
    memoryTotalMb: number;
    memoryFreeMb: number;
}

export const EMPTY_DEVICE_STATUS: DeviceStatus = {
    deviceId: '',
    ip: '',
    model: '',
    system: '',
    battery: 0,
    storageFreeMb: 0,
    storageTotalMb: 0,
    memoryTotalMb: 0,
    memoryFreeMb: 0,
};

function lineValue(lines: string[], prefix: string): string {
    const target = prefix + ':';
    for (const line of lines) {
        if (line.indexOf(target) === 0) {
            return line.slice(target.length).replace(/\u0000/g, '').trim();
        }
    }
    return '';
}

export async function loadDeviceStatus(): Promise<DeviceStatus> {
    const script =
        'echo "ID:$(cat /proc/sys/kernel/random/boot_id 2>/dev/null)"; ' +
        'echo "IP:$(ip -o -4 addr show 2>/dev/null | grep -v \'127.0.0.1\' | head -1 | awk \'{print $4}\' | cut -d/ -f1)"; ' +
        'echo "MODEL:$(cat /proc/device-tree/model 2>/dev/null | tr -d \'\\000\' | tr -d \'\\r\\n\')"; ' +
        'echo "MODEL2:$(cat /sys/firmware/devicetree/base/model 2>/dev/null | tr -d \'\\000\' | tr -d \'\\r\\n\')"; ' +
        'echo "SYS:$(uname -sr 2>/dev/null)"; ' +
        'echo "BAT:$(cat /sys/class/power_supply/battery/capacity 2>/dev/null || cat /sys/class/power_supply/BAT0/capacity 2>/dev/null)"; ' +
        'echo "STOR:$(df -k /userdisk 2>/dev/null | tail -1)"; ' +
        'echo "MEMTOTAL:$(awk \'/^MemTotal:/{print $2}\' /proc/meminfo 2>/dev/null)"; ' +
        'echo "MEMAVAIL:$(awk \'/^MemAvailable:/{print $2}\' /proc/meminfo 2>/dev/null)"; ' +
        'echo "MEMFREE:$(awk \'/^MemFree:/{print $2}\' /proc/meminfo 2>/dev/null)"; ' +
        'echo "MEMBUF:$(awk \'/^Buffers:/{print $2}\' /proc/meminfo 2>/dev/null)"; ' +
        'echo "MEMCACHE:$(awk \'/^Cached:/{print $2}\' /proc/meminfo 2>/dev/null)"';
    const raw = await withTimeout(exec(script), 4000, '');
    const lines = String(raw || '').split('\n');
    const status: DeviceStatus = { ...EMPTY_DEVICE_STATUS };

    status.deviceId = lineValue(lines, 'ID');
    status.ip = lineValue(lines, 'IP');
    status.model = lineValue(lines, 'MODEL') || lineValue(lines, 'MODEL2');
    if (!status.model) { status.model = 'A6P'; }
    status.system = lineValue(lines, 'SYS');
    status.battery = Number(lineValue(lines, 'BAT')) || 0;

    const stor = lineValue(lines, 'STOR').split(/\s+/);
    // df -kP: Filesystem 1024-blocks Used Available Capacity Mounted
    if (stor.length >= 4) {
        status.storageTotalMb = Math.round((Number(stor[1]) || 0) / 1024);
        status.storageFreeMb = Math.round((Number(stor[3]) || 0) / 1024);
    }

    const memTotalKb = Number(lineValue(lines, 'MEMTOTAL')) || 0;
    const memAvailKb = Number(lineValue(lines, 'MEMAVAIL')) || 0;
    const memFreeKb = Number(lineValue(lines, 'MEMFREE')) || 0;
    const memBufKb = Number(lineValue(lines, 'MEMBUF')) || 0;
    const memCacheKb = Number(lineValue(lines, 'MEMCACHE')) || 0;
    if (memTotalKb > 0) {
        status.memoryTotalMb = Math.round(memTotalKb / 1024);
        const avail = memAvailKb > 0 ? memAvailKb : (memFreeKb + memBufKb + memCacheKb);
        status.memoryFreeMb = Math.round(avail / 1024);
    }
    return status;
}

export function formatMb(mb: number): string {
    if (!mb || mb <= 0) { return '--'; }
    if (mb >= 1024) { return `${(mb / 1024).toFixed(1)}G`; }
    return `${mb}M`;
}
