import * as vscode from 'vscode';
import { Discovery } from './discovery';
import { MaixDevice } from './device';
import { WifiInfo } from './wifiStatus';

/** Set from activate(): photo of the real board, used as the device icon. */
export let boardIcon: vscode.Uri | undefined;
export function setBoardIcon(uri: vscode.Uri) {
  boardIcon = uri;
}

export class DeviceItem extends vscode.TreeItem {
  constructor(public readonly ip: string, public readonly deviceName: string, connected: boolean, state: string, info: string, wifi?: WifiInfo) {
    super(deviceName, vscode.TreeItemCollapsibleState.None);
    this.description = connected ? `${ip} · ${state}${wifi?.connected ? ` · Wi-Fi ✓ ${wifi.ssid ?? ''}` : ''}` : ip;
    this.tooltip = new vscode.MarkdownString(`**${deviceName}**\n\nIP: \`${ip}\`${info ? `\n\n${info}` : ''}`);
    this.contextValue = connected ? 'device-connected' : 'device';
    this.iconPath = boardIcon ?? new vscode.ThemeIcon(connected ? 'vm-running' : 'vm');
    if (connected) this.label = { label: `● ${deviceName}`, highlights: [[0, 1]] };
    if (!connected) {
      this.command = { command: 'kidbright.connect', title: 'Connect', arguments: [this] };
    }
  }
}

export class DeviceTreeProvider implements vscode.TreeDataProvider<DeviceItem> {
  private _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChange.event;
  wifi: WifiInfo | undefined;

  constructor(private discovery: Discovery, private device: MaixDevice) {
    discovery.on('changed', () => this.refresh());
    device.on('state', () => this.refresh());
    device.on('deviceInfo', () => this.refresh());
  }

  refresh() {
    this._onDidChange.fire();
  }

  getTreeItem(e: DeviceItem) {
    return e;
  }

  getChildren(): DeviceItem[] {
    const items = new Map<string, DeviceItem>();
    const connectedIp = this.device.state !== 'disconnected' ? this.device.ip : '';
    for (const d of this.discovery.list()) {
      const conn = d.ip === connectedIp;
      items.set(d.ip, new DeviceItem(d.ip, d.name, conn, this.device.state, conn ? this.device.info : '', conn ? this.wifi : undefined));
    }
    if (connectedIp && !items.has(connectedIp)) {
      items.set(connectedIp, new DeviceItem(connectedIp, this.device.name, true, this.device.state, this.device.info, this.wifi));
    }
    return [...items.values()];
  }
}
