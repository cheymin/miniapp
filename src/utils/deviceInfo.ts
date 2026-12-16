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
        if (line.indexOf(target) === 0) { return line.slice(target.length).trim(); }
    }
    return '';
}

export async function loadDeviceStatus(): Promise<DeviceStatus> {
    const script =
        'echo "ID:$(getprop ro.serialno 2>/dev/null || cat /proc/sys/kernel/random/boot_id 2>/dev/null)"; ' +
        'echo "IP:$(ip -o -4 addr show 2>/dev/null | grep -v \'127.0.0.1\' | head -1 | awk \'{print $4}\' | cut -d/ -f1)"; ' +
        'echo "MODEL:$(getprop ro.product.model 2>/dev/null || cat /proc/device-tree/model 2>/dev/null)"; ' +
        'echo "SYS:$(getprop ro.build.display.id 2>/dev/null || uname -r 2>/dev/null)"; ' +
        'echo "BAT:$(cat /sys/class/power_supply/battery/capacity 2>/dev/null || cat /sys/class/power_supply/BAT0/capacity 2>/dev/null)"; ' +
        'echo "STOR:$(df -k /userdisk 2>/dev/null | tail -1)"; ' +
        'echo "MEM:$(head -3 /proc/meminfo 2>/dev/null | tr \'\\n\' \'|\')"';
    const raw = await withTimeout(exec(script), 4000, '');
    const lines = String(raw || '').split('\n');
    const status: DeviceStatus = { ...EMPTY_DEVICE_STATUS };

    status.deviceId = lineValue(lines, 'ID');
    status.ip = lineValue(lines, 'IP');
    status.model = lineValue(lines, 'MODEL');
    status.system = lineValue(lines, 'SYS');
    status.battery = Number(lineValue(lines, 'BAT')) || 0;

    const stor = lineValue(lines, 'STOR').split(/\s+/);
    // df -k: Filesystem 1K-blocks Used Available Use% Mounted on
    if (stor.length >= 4) {
        status.storageTotalMb = Math.round((Number(stor[1]) || 0) / 1024);
        status.storageFreeMb = Math.round((Number(stor[3]) || 0) / 1024);
    }

    const memRaw = lineValue(lines, 'MEM');
    const totalMatch = /MemTotal:\s*(\d+)\s*kB/i.exec(memRaw);
    const availMatch = /MemAvailable:\s*(\d+)\s*kB/i.exec(memRaw);
    const freeMatch = /MemFree:\s*(\d+)\s*kB/i.exec(memRaw);
    if (totalMatch) { status.memoryTotalMb = Math.round(Number(totalMatch[1]) / 1024); }
    if (availMatch) {
        status.memoryFreeMb = Math.round(Number(availMatch[1]) / 1024);
    } else if (freeMatch) {
        status.memoryFreeMb = Math.round(Number(freeMatch[1]) / 1024);
    }
    return status;
}

export function formatMb(mb: number): string {
    if (!mb || mb <= 0) { return '--'; }
    if (mb >= 1024) { return `${(mb / 1024).toFixed(1)}G`; }
    return `${mb}M`;
}
