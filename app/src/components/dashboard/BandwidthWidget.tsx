import { BandwidthStats } from '../../types';
import { formatBytes } from '../../utils';

interface BandwidthWidgetProps {
    bandwidth: BandwidthStats | null;
}

export function BandwidthWidget({ bandwidth }: BandwidthWidgetProps) {
    if (!bandwidth) return null;

    const totalBytes = bandwidth.up_bytes + bandwidth.down_bytes;
    const limit = 250 * 1024 * 1024 * 1024;
    const percent = Math.min((totalBytes / limit) * 100, 100);

    return (
        <div className="px-2 py-2 rounded-md bg-telegram-elevated/70 border border-telegram-border/70 text-[11px] text-telegram-subtext space-y-1.5">
            <div className="flex items-center justify-between">
                <span>Daily Traffic</span>
                <span className="font-mono text-telegram-text">{formatBytes(totalBytes)}</span>
            </div>
            <div className="w-full bg-telegram-border rounded-full h-1 overflow-hidden">
                <div
                    className="bg-telegram-primary h-full rounded-full transition-all duration-300"
                    style={{ width: `${percent}%` }}
                />
            </div>
        </div>
    );
}
