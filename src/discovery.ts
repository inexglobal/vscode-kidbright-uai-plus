import * as os from 'os';
import mdns from 'multicast-dns';
import { EventEmitter } from 'events';

export interface FoundDevice {
  name: string;
  ip: string;
  lastSeen: number;
}

/**
 * Finds MaixCAM devices by querying `_ssh._tcp.local` PTR records over mDNS on
 * every IPv4 interface, then resolving the A record of names that start with the prefix.
 * Same approach as MaixVision.
 */
export class Discovery extends EventEmitter {
  private instances = new Map<string, mdns.MulticastDNS>();
  private devices = new Map<string, FoundDevice>();
  private timer: NodeJS.Timeout | null = null;

  constructor(private prefix: string) {
    super();
  }

  /** Comma-separated list of hostname prefixes, e.g. "kidbright,maixcam". */
  setPrefix(prefix: string) {
    prefix = prefix.trim().toLowerCase() || 'kidbright';
    if (prefix === this.prefix) return;
    this.prefix = prefix;
    this.devices.clear();
    this.emit('changed');
  }

  list(): FoundDevice[] {
    return [...this.devices.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  private matches(name: string) {
    const n = name.toLowerCase();
    return this.prefix.split(',').map((p) => p.trim()).filter(Boolean).some((p) => n.startsWith(p));
  }

  private ensureInstances() {
    const ifaces = os.networkInterfaces();
    for (const infos of Object.values(ifaces)) {
      for (const info of infos ?? []) {
        if (info.internal || info.family !== 'IPv4' || this.instances.has(info.address)) continue;
        try {
          const inst = mdns({ bind: '0.0.0.0', interface: info.address, ttl: 255, reuseAddr: true } as mdns.Options);
          inst.on('error', () => undefined);
          inst.on('response', (resp) => this.onResponse(inst, resp));
          this.instances.set(info.address, inst);
        } catch {
          /* interface may not support multicast */
        }
      }
    }
  }

  private onResponse(inst: mdns.MulticastDNS, resp: { answers: any[]; additionals?: any[] }) {
    const records = [...(resp.answers ?? []), ...(resp.additionals ?? [])];
    let changed = false;
    for (const a of records) {
      if (a.type === 'PTR' && a.name === '_ssh._tcp.local' && typeof a.data === 'string' && this.matches(a.data)) {
        const host = a.data.replace('._ssh._tcp', '');
        inst.query([{ name: host, type: 'A' }]);
      } else if (a.type === 'A' && typeof a.name === 'string' && this.matches(a.name)) {
        const name = a.name.replace(/\.local$/, '');
        const existing = this.devices.get(a.data);
        if (!existing || existing.name !== name) changed = true;
        this.devices.set(a.data, { name, ip: a.data, lastSeen: Date.now() });
      }
    }
    if (changed) this.emit('changed');
  }

  query() {
    this.ensureInstances();
    // Forget devices not seen for 30 s.
    const now = Date.now();
    let changed = false;
    for (const [ip, d] of this.devices) {
      if (now - d.lastSeen > 30000) {
        this.devices.delete(ip);
        changed = true;
      }
    }
    if (changed) this.emit('changed');
    for (const inst of this.instances.values()) {
      try {
        inst.query([{ name: '_ssh._tcp.local', type: 'PTR' }]);
      } catch {
        /* ignore */
      }
    }
  }

  start(intervalMs = 3000) {
    this.stop();
    this.query();
    this.timer = setInterval(() => this.query(), intervalMs);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  dispose() {
    this.stop();
    for (const inst of this.instances.values()) {
      try {
        inst.destroy();
      } catch {
        /* ignore */
      }
    }
    this.instances.clear();
  }
}
