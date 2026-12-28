import Gio from 'gi://Gio';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {
    compactSessionActivity, compactTempLines, dockPercent, dockQuotaLabel, formatReset,
    isRunning, pacingFraction, quotaState, spokenQuota,
} from './model.mjs';
import {quotaRing, quotaTrack} from './draw.mjs';

const BUS = 'local.quota.Pulse.QuickActions';
const PROVIDERS = ['codex', 'claude', 'antigravity'];

// Một nút duy nhất trên thanh GNOME. Khi Dock ở cạnh bên và chọn thanh trên,
// nút hiện số quota thay cho biểu tượng; menu giống nhau ở mọi chế độ.
export class QuickActions {
    constructor(read) {
        this.read = read;
        this.button = new PanelMenu.Button(0.5, 'Quota Pulse');
        this.box = new St.BoxLayout({style_class: 'qw-panel', y_align: Clutter.ActorAlign.CENTER});
        this.button.add_child(this.box);
        this.menu = this.button.menu;
        this.menu.connect('open-state-changed', (_menu, open) => {
            if (open) this.renderMenu();
        });
        this.button.connect('style-changed', () => this.renderBar());
        try {
            this.renderBar();
            this.renderMenu(); // GNOME không mở menu rỗng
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

    refresh() {
        this.renderBar();
        if (this.menu.isOpen) this.renderMenu();
    }

    renderBar() {
        const {settings, quotas, alerts, sessions, bar} = this.read();
        let light = false;
        if (this.button.get_stage()) {
            const {red, green, blue} = this.button.get_theme_node().get_foreground_color();
            light = red * 0.299 + green * 0.587 + blue * 0.114 < 128;
        }
        const items = bar.map(id => {
            const state = quotaState(id, quotas.get(id), settings, alerts);
            const {tight} = state;
            const running = isRunning(id, sessions);
            const caption = tight?.id === 'weekly' ? 'WK ' : '';
            return {
                id, running, tone: tight ? tight.tone : 'qw-muted',
                percent: tight ? dockPercent(tight.percentRemaining, settings.usageDisplay) : null,
                text: tight ? `${tight.mark ? tight.mark + ' ' : ''}${caption}${dockQuotaLabel(tight.percentRemaining, settings, true)}` : '—',
                spoken: spokenQuota(state, running, settings),
            };
        });
        const signature = JSON.stringify([light, items]);
        if (signature === this.barSignature) return;
        this.barSignature = signature;
        this.button.accessible_name = ['Quota Pulse', ...items.map(item => item.spoken)].join('. ');
        this.box.destroy_all_children();
        if (light) this.box.add_style_class_name('qw-theme-paper');
        else this.box.remove_style_class_name('qw-theme-paper');
        if (!items.length) {
            this.box.add_child(new St.Icon({icon_name: 'quota-pulse', style_class: 'system-status-icon'}));
            return;
        }
        for (const {id, running, tone, percent, text} of items) {
            const item = new St.BoxLayout({style_class: 'qw-panel-item'});
            item.add_child(quotaRing(id, percent, 'qw-panel-ring'));
            item.add_child(new St.Label({text, style_class: `qw-panel-value ${tone}`, y_align: Clutter.ActorAlign.CENTER}));
            if (running) item.add_child(new St.Label({text: '●', style_class: 'qw-panel-live qw-live-text', y_align: Clutter.ActorAlign.CENTER}));
            this.box.add_child(item);
        }
    }

    renderMenu() {
        const {settings, quotas, theme, alerts, sessions} = this.read();
        const vi = settings.language === 'vi';
        const tr = (en, vn) => vi ? vn : en;
        const now = Date.now();
        const states = PROVIDERS.filter(id => settings.enabledProviders.includes(id))
            .map(id => ({...quotaState(id, quotas.get(id), settings, alerts, now), running: isRunning(id, sessions)}));

        const all = states.flatMap(s => s.windows.map(w => ({...w, name: s.name, end: w.percentRemaining === 0 ? now : w.depletes})));
        const soon = all.filter(w => w.end !== null).sort((a, b) => a.end - b.end)[0];
        const lowest = [...all].sort((a, b) => a.percentRemaining - b.percentRemaining)[0];
        const period = w => w.id === 'session' ? '5H' : tr('Week', 'Tuần');
        const title = soon ? `${soon.name} · ${period(soon)} · ` + (soon.percentRemaining === 0 ? tr('Limit reached', 'Đã hết quota')
            : tr('May run out in ~', 'Có thể hết sau ~') + formatReset(new Date(soon.end).toISOString(), 'countdown', now))
            : lowest ? `${lowest.name} · ${period(lowest)} · ${dockQuotaLabel(lowest.percentRemaining, settings)}`
                : tr('No fresh readings', 'Chưa có số liệu mới');

        const rows = states.map(({id, name, windows, running}) => ({id, name, running, limits: ['session', 'weekly'].map(key => {
            const w = windows.find(item => item.id === key);
            if (!w) return {period: period({id: key}), value: '—', reset: '', percent: 0, tone: '', pacing: null};
            return {
                period: period(w), value: (w.mark ? w.mark + ' ' : '') + dockQuotaLabel(w.percentRemaining, settings),
                percent: dockPercent(w.percentRemaining, settings.usageDisplay), tone: w.tone,
                reset: formatReset(w.resetsAt, settings.resetDisplay, now, w.id, settings.language),
                pacing: settings.showPacing ? pacingFraction(w.id, w.resetsAt, settings.usageDisplay, now) : null,
            };
        })}));
        const info = compactSessionActivity(sessions, settings, states[0]?.id);
        const activity = info.session ? [info.top, compactTempLines(info.session, settings).top] : [info.top];

        // Dựng lại lệnh chỉ khi đổi ngôn ngữ hoặc chế độ riêng tư, để không mất chỗ đang chọn bằng bàn phím.
        const shape = JSON.stringify([vi, settings.privacyMode]);
        if (shape !== this.menuShape) {
            this.menuShape = shape;
            this.menuSignature = null;
            this.buildMenu(settings, tr);
        }
        const signature = JSON.stringify([theme, title, activity, rows.map(r => ({...r,
            limits: r.limits.map(l => ({...l, pacing: l.pacing === null ? null : Math.round(l.pacing)}))}))]);
        if (signature === this.menuSignature) return;
        this.menuSignature = signature;
        this.menu.box.style_class = `popup-menu-content qw-quick qw-theme-${theme}`;
        this.block.accessible_name = [title, ...rows.map(r => `${r.name}${r.running ? tr(' running', ' đang chạy') : ''} ` +
            r.limits.map(l => `${l.period} ${l.value}`).join(', ')), ...activity].join('. ');
        const stack = this.stack;
        stack.destroy_all_children();
        const text = (value, style) => new St.Label({text: value, style_class: style, y_align: Clutter.ActorAlign.CENTER});
        stack.add_child(text(title, 'qw-quick-title'));
        for (const {id, name, running, limits} of rows) {
            const head = new St.BoxLayout({style_class: 'qw-quick-name'});
            head.add_child(text('■', `qw-quick-swatch qw-p-${id}`));
            const heading = text(name, 'qw-quick-title');
            heading.x_expand = true;
            head.add_child(heading);
            if (running) head.add_child(text(tr('● Running', '● Đang chạy'), 'qw-quick-live qw-live-text'));
            stack.add_child(head);
            for (const limit of limits) {
                const line = new St.BoxLayout({style_class: 'qw-quick-row'});
                line.add_child(text(limit.period, 'qw-quick-period qw-muted'));
                line.add_child(quotaTrack(limit.percent, limit.tone, limit.pacing, theme === 'paper'));
                line.add_child(text(limit.value, `qw-quick-value ${limit.tone}`));
                line.add_child(text(limit.reset, 'qw-quick-reset qw-muted'));
                stack.add_child(line);
            }
        }
        activity.forEach((value, i) => stack.add_child(text(value, i ? 'qw-muted' : 'qw-quick-session')));
    }

    buildMenu(settings, tr) {
        this.menu.removeAll();
        this.block = new PopupMenu.PopupBaseMenuItem({reactive: true, can_focus: true, activate: false});
        this.stack = new St.BoxLayout({vertical: true, style_class: 'qw-quick-stack', x_expand: true});
        this.block.add_child(this.stack);
        this.menu.addMenuItem(this.block);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const privacy = settings.privacyMode ? tr('Show session details', 'Hiện chi tiết phiên') :
            tr('Hide session details', 'Ẩn chi tiết phiên');
        for (const [title, flag] of [
            [tr('Copy quota', 'Sao chép quota'), '--quick-copy'],
            [tr('Prepare handoff', 'Chuẩn bị bàn giao'), '--quick-pass'],
            [tr('Refresh', 'Làm mới'), '--quick-refresh'],
            [privacy, '--quick-privacy'],
            [tr('Open Quota Pulse', 'Mở Quota Pulse'), '--show-popup'],
        ]) this.menu.addAction(title, () => {
            try {
                Gio.Subprocess.new(['/usr/bin/quota-pulse', flag], Gio.SubprocessFlags.NONE);
            } catch (_error) {
                Main.notifyError('Quota Pulse', tr('Could not open the app', 'Không mở được ứng dụng'));
            }
        });
    }
}
