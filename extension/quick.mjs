import Gio from 'gi://Gio';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {quotaLabel, formatReset} from './model.mjs';

const BUS = 'local.quota.Pulse.QuickActions';
const providers = {codex:'Codex', claude:'Claude', antigravity:'Anti'};

export class QuickActions {
    constructor(read) {
        this.read = read;
        this.button = new PanelMenu.Button(0.5, 'Quota Pulse');
        this.button.add_child(new St.Icon({icon_name:'quota-pulse', style_class:'system-status-icon'}));
        this.menu = this.button.menu;
        this.menu.connect('open-state-changed', (_menu, open) => {
            if (open) this.render();
        });
        try {
            this.render();
            Main.panel.addToStatusArea('quota-pulse', this.button);
            this.owner = Gio.bus_own_name(Gio.BusType.SESSION, BUS, Gio.BusNameOwnerFlags.NONE, null, null, null);
        } catch (error) {
            this.destroy();
            throw error;
        }
    }

    destroy() {
        this.button.destroy();
        if (this.owner) Gio.bus_unown_name(this.owner);
    }

    render() {
        const {settings, quotas, theme} = this.read();
        const vi = settings.language === 'vi';
        const tr = (en, vn) => vi ? vn : en;
        const now = Date.now();
        const used = settings.usageDisplay === 'used';
        const rows = [];
        let soon = Infinity, forecast = '', lowest = Infinity, fallback = '';
        for (const [id, name] of Object.entries(providers)) {
            if (!settings.enabledProviders.includes(id)) continue;
            const p = quotas.get(id);
            const sampled = Date.parse(p?.quotaSampledAt);
            const stale = !p || p.stale || p.error || (p.quotaSampledAt != null &&
                !(sampled <= now && now-sampled <= (p.quotaSource==='desktop'?1200000:480000)));
            const limits = [];
            for (const key of ['session','weekly']) {
                const w = p?.windows?.find(item => item.id === key);
                const period = key === 'session' ? '5H' : tr('Week','Tuần');
                const rem = w?.percentRemaining;
                const reset = Date.parse(w?.resetsAt);
                if (stale || !Number.isFinite(rem) || rem<0 || rem>100 || (w.resetsAt && !(reset>now))) {
                    limits.push({period, value:'—', fill:0});
                    continue;
                }
                const value = quotaLabel(rem, settings);
                const low = settings.lowQuotaPercent;
                const tone = rem < low ? ' crit' : rem < low+15 ? ' warn' : '';
                limits.push({period, value, tone, fill:used ? 100-rem : rem});
                if (rem < lowest) {
                    lowest = rem;
                    fallback = name+' · '+period+' · '+value;
                }
                const end = rem===0 ? now : p.activity?.tempMetrics?.quotaTrends?.[key]?.depletesAt*1000;
                if (end>=now && end<soon && (rem===0 || end<reset)) {
                    soon=end;
                    forecast = name+' · '+period+' · '+(rem===0 ? tr('Limit reached','Đã hết quota') :
                        tr('May run out in ~','Có thể hết sau ~')+formatReset(new Date(end).toISOString(),'countdown',now));
                }
            }
            rows.push({name,limits});
        }
        const title = forecast || fallback || tr('No fresh readings','Chưa có số liệu mới');
        const signature = JSON.stringify([theme,vi,used,settings.privacyMode,title,rows]);
        if (signature === this.signature) return;
        this.menu.removeAll();
        this.menu.box.style_class = 'popup-menu-content qw-quick qw-theme-'+theme;
        const block = new PopupMenu.PopupBaseMenuItem({reactive:true,can_focus:true,activate:false});
        const stack = new St.BoxLayout({vertical:true,style_class:'qw-quick-stack',x_expand:true});
        block.accessible_name = [title,...rows.map(r=>r.name+' '+r.limits.map(w=>w.period+' '+w.value).join(', '))].join('. ');
        block.add_child(stack);
        this.menu.addMenuItem(block);
        stack.add_child(new St.Label({text:title,style_class:'qw-quick-title'}));
        for (const {name,limits} of rows) {
            stack.add_child(new St.Label({text:name,style_class:'qw-quick-name'}));
            for (const {period,value,fill,tone} of limits) {
                const line = new St.BoxLayout({style_class:'qw-quick-row',y_align:Clutter.ActorAlign.CENTER});
                line.add_child(new St.Label({text:period,style_class:'qw-quick-period'}));
                const bar = new St.BoxLayout({style_class:'qw-quick-bar',y_align:Clutter.ActorAlign.CENTER});
                bar.add_child(new St.Widget({style_class:'qw-quick-fill'+(tone||''),style:'width: '+(1.36*fill)+'px;'}));
                line.add_child(bar);
                line.add_child(new St.Label({text:value,x_expand:true,x_align:Clutter.ActorAlign.END}));
                stack.add_child(line);
            }
        }
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const privacy = settings.privacyMode ? tr('Show session details','Hiện chi tiết phiên') :
            tr('Hide session details','Ẩn chi tiết phiên');
        for (const [title,flag] of [
            [tr('Copy quota','Sao chép quota'),'--quick-copy'],
            [tr('Prepare handoff','Chuẩn bị bàn giao'),'--quick-pass'],
            [tr('Refresh','Làm mới'),'--quick-refresh'],
            [privacy,'--quick-privacy'],
            [tr('Open Quota Pulse','Mở Quota Pulse'),'--show-popup'],
        ]) this.menu.addAction(title, () => {
            try {
                Gio.Subprocess.new(['/usr/bin/quota-pulse',flag],Gio.SubprocessFlags.NONE);
            } catch (_error) {
                Main.notifyError('Quota Pulse',tr('Could not open the app','Không mở được ứng dụng'));
            }
        });
        this.signature = signature;
    }
}
