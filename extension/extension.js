import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
    DEFAULT_SETTINGS,
    adaptiveBorderRadius,
    compactSessionActivity,
    compactTempLines,
    focusState,
    formatReset,
    isPopupWindow,
    normalizeSettings,
    pacingFraction,
    placementForSide,
    providerForWindow,
    quotasFromSnapshot,
    sideAtPoint,
    slotsForDock,
    splitPlacements,
    visibleProviders,
} from './model.mjs';

const PROVIDER_GLYPHS = {
    claude: '✳',
    codex: '⬡',
    antigravity: '✦',
};

const PROVIDER_CODES = {
    claude: 'CLD',
    codex: 'CDX',
    antigravity: 'AGY',
};

const PROVIDER_NAMES = {
    claude: 'Claude',
    codex: 'Codex',
    antigravity: 'Antigravity',
};

const DRAG_THRESHOLD = 8;

function label(text, styleClass) {
    const actor = new St.Label({text, style_class: styleClass, y_align: Clutter.ActorAlign.CENTER});
    actor.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    return actor;
}

export default class QuotaWidgetDock extends Extension {
    enable() {
        try { Gio.Subprocess.new(['/usr/bin/quota-pulse', '--start-producer'], Gio.SubprocessFlags.NONE); }
        catch (_error) { console.error('Quota Pulse: không khởi động được producer'); }

        this._settingsDir = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_config_dir(), 'quota-pulse']));
        this._settingsFile = this._settingsDir.get_child('settings.json');
        this._placementDir = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_config_dir(), 'quota-pulse-dock']));
        this._settings = this._loadSettings();

        this._indicator = this._makeChromeActor('QuotaWidget');
        this._auxIndicator = this._makeChromeActor('QuotaWidgetActivity');
        this._indicator.connect('event', (_actor, event) => this._onPointer(event, 'quota'));
        this._auxIndicator.connect('event', (_actor, event) => this._onPointer(event, 'aux'));

        this._quotas = new Map();
        this._recentSessions = [];
        this._quotaWidth = 0;
        this._auxWidth = 0;
        this._layoutIdle = 0;
        this._snapshotDebounce = 0;
        this._settingsDebounce = 0;
        this._dock = null;
        this._dockSignals = [];
        this._lastVisibleDockBounds = null;
        this._lastVisibleDockKey = null;
        this._appliedRadius = undefined;
        this._drag = null;
        this._focus = null;
        this._focusInitialized = false;
        this._lastProvider = null;
        try {
            const [, bytes] = this._placementDir.get_child('provider').load_contents(null);
            const id = new TextDecoder().decode(bytes).trim();
            if (PROVIDER_CODES[id]) this._lastProvider = id;
        } catch (_) {}
        this._focusWindow = null;
        this._titleSignal = 0;
        this._tracker = Shell.WindowTracker.get_default();

        const snapshotDir = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_cache_dir(), 'quota-pulse']));
        this._snapshotFile = snapshotDir.get_child('snapshot.json');
        try {
            this._snapshotMonitor = snapshotDir.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
            this._snapshotMonitor.connect('changed', (_m, file, other) => {
                if (file.equal(this._snapshotFile) || other?.equal(this._snapshotFile))
                    this._queueSnapshot();
            });
        } catch (_error) {}

        try {
            GLib.mkdir_with_parents(this._settingsDir.get_path(), 0o700);
            this._settingsMonitor = this._settingsDir.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
            this._settingsMonitor.connect('changed', (_m, file, other) => {
                if (file.equal(this._settingsFile) || other?.equal(this._settingsFile))
                    this._queueSettings();
            });
        } catch (_error) {}

        const themeContext = St.ThemeContext.get_for_stage(global.stage);
        this._signals = [
            [global.display, global.display.connect('notify::focus-window', () => this._onFocusChanged())],
            [global.display, global.display.connect('workareas-changed', () => this._queuePlacement())],
            [Main.layoutManager, Main.layoutManager.connect('monitors-changed', () => this._queuePlacement())],
            [Main.extensionManager, Main.extensionManager.connect('extension-state-changed', () => this._queuePlacement())],
            [themeContext, themeContext.connect('notify::scale-factor', () => this._queuePlacement())],
        ];

        Main.layoutManager.addChrome(this._indicator, {affectsInputRegion: true, trackFullscreen: true});
        Main.layoutManager.addChrome(this._auxIndicator, {affectsInputRegion: true, trackFullscreen: true});
        this._applyTheme();
        this._onFocusChanged();
        this._readSnapshot();
        this._snapshotPoll = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 15, () => {
            this._readSnapshot();
            return GLib.SOURCE_CONTINUE;
        });
        this._queuePlacement();
    }

    _makeChromeActor(name) {
        return new St.BoxLayout({
            style_class: 'quota-pulse-dock-widget',
            reactive: true,
            track_hover: true,
            can_focus: true,
            clip_to_allocation: true,
            accessible_name: name,
        });
    }

    disable() {
        this._writeCurrent(null);
        this._finishDrag();
        for (const source of [this._layoutIdle, this._snapshotDebounce, this._settingsDebounce, this._snapshotPoll]) {
            if (source)
                GLib.source_remove(source);
        }
        this._layoutIdle = this._snapshotDebounce = this._settingsDebounce = this._snapshotPoll = 0;
        this._snapshotMonitor?.cancel();
        this._snapshotMonitor = null;
        this._settingsMonitor?.cancel();
        this._settingsMonitor = null;
        this._watchFocus(null);
        this._watchDock(null);
        this._lastVisibleDockBounds = null;
        this._lastVisibleDockKey = null;
        this._appliedRadius = undefined;
        for (const [object, id] of this._signals ?? [])
            object.disconnect(id);
        this._signals = [];

        for (const actor of [this._indicator, this._auxIndicator]) {
            if (actor) {
                Main.layoutManager.removeChrome(actor);
                actor.destroy();
            }
        }
        this._indicator = null;
        this._auxIndicator = null;
    }

    _loadSettings() {
        try {
            const [, bytes] = this._settingsFile.load_contents(null);
            return normalizeSettings(JSON.parse(new TextDecoder().decode(bytes)));
        } catch (_error) {
            return normalizeSettings(DEFAULT_SETTINGS);
        }
    }

    _saveSettings(patch) {
        this._settings = normalizeSettings({...this._settings, ...patch});
        try {
            GLib.mkdir_with_parents(this._settingsDir.get_path(), 0o700);
            this._settingsFile.replace_contents(
                new TextEncoder().encode(`${JSON.stringify(this._settings, null, 2)}\n`),
                null, false, Gio.FileCreateFlags.PRIVATE, null);
        } catch (error) {
            console.error(`QuotaWidget: không lưu được settings.json: ${error.message}`);
        }
        this._applyTheme();
        this._render();
        this._queuePlacement();
    }

    _queueSettings() {
        if (this._settingsDebounce)
            GLib.source_remove(this._settingsDebounce);
        this._settingsDebounce = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 120, () => {
            this._settingsDebounce = 0;
            this._settings = this._loadSettings();
            this._applyTheme();
            this._render();
            this._queuePlacement();
            return GLib.SOURCE_REMOVE;
        });
    }

    _applyTheme() {
        const cls = `qw-theme-${this._settings.theme}`;
        for (const actor of [this._indicator, this._auxIndicator]) {
            if (!actor) continue;
            for (const t of ['qw-theme-obsidian', 'qw-theme-warm', 'qw-theme-paper'])
                actor.remove_style_class_name(t);
            actor.add_style_class_name(cls);
        }
    }

    _onPointer(event, source) {
        const type = event.type();
        const ctrlHeld = (event.get_state() & Clutter.ModifierType.CONTROL_MASK) !== 0;

        if (type === Clutter.EventType.BUTTON_PRESS && event.get_button() === 1) {
            const [x, y] = event.get_coords();
            const panelWasVisible = this._panelIsVisible();
            const actor = source === 'aux' ? this._auxIndicator : this._indicator;
            this._drag = {
                x, y, source, ctrlHeld, panelWasVisible,
                grab: global.stage.grab(actor),
                started: false,
                side: null,
            };
            return Clutter.EVENT_STOP;
        }

        if (!this._drag) {
            if (type === Clutter.EventType.KEY_PRESS &&
                [Clutter.KEY_Return, Clutter.KEY_space].includes(event.get_key_symbol())) {
                this._setPanelVisibility(!this._panelIsVisible());
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        }

        if (type === Clutter.EventType.MOTION) {
            const [x, y] = event.get_coords();
            const allowDrag = this._drag.ctrlHeld || !this._settings.splitDock;
            if (allowDrag && !this._drag.started && Math.hypot(x - this._drag.x, y - this._drag.y) >= DRAG_THRESHOLD) {
                this._drag.started = true;
                this._indicator.add_style_class_name('quota-pulse-dock-dragging');
                this._auxIndicator.add_style_class_name('quota-pulse-dock-dragging');
            }
            if (this._drag.started && this._slots) {
                const side = sideAtPoint(this._slots, x, y);
                if (side) {
                    const targetQuotaSide = this._drag.source === 'aux' ? (side === 'left' ? 'right' : 'left') : side;
                    if (this._drag.side !== targetQuotaSide) {
                        this._drag.side = targetQuotaSide;
                        this._queuePlacement();
                    }
                }
            }
            return Clutter.EVENT_STOP;
        }

        if (type === Clutter.EventType.BUTTON_RELEASE && event.get_button() === 1) {
            const wasDrag = this._drag.started;
            const panelWasVisible = this._drag.panelWasVisible;
            const newSide = wasDrag ? this._drag.side : null;
            this._finishDrag();
            if (newSide && newSide !== this._settings.quotaSide) {
                this._saveSettings({quotaSide: newSide});
            } else {
                this._queuePlacement();
            }
            if (!wasDrag)
                this._setPanelVisibility(!panelWasVisible);
            return Clutter.EVENT_STOP;
        }

        if (type === Clutter.EventType.KEY_PRESS && event.get_key_symbol() === Clutter.KEY_Escape) {
            this._finishDrag();
            this._queuePlacement();
            return Clutter.EVENT_STOP;
        }

        return Clutter.EVENT_PROPAGATE;
    }

    _finishDrag() {
        if (!this._drag) return;
        this._drag.grab?.dismiss();
        this._drag = null;
        this._indicator?.remove_style_class_name('quota-pulse-dock-dragging');
        this._auxIndicator?.remove_style_class_name('quota-pulse-dock-dragging');
    }

    _watchFocus(window) {
        if (this._focusWindow === window) return;
        if (this._titleSignal)
            this._focusWindow.disconnect(this._titleSignal);
        this._focusWindow = window;
        this._titleSignal = window?.connect('notify::title', () => this._onFocusChanged()) ?? 0;
    }

    _writeCurrent(provider) {
        try {
            const dir = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'quota-pulse-dock']);
            GLib.mkdir_with_parents(dir, 0o700);
            Gio.File.new_for_path(GLib.build_filenamev([dir, 'current-provider']))
                .replace_contents(new TextEncoder().encode(provider ?? ''), null, false, Gio.FileCreateFlags.PRIVATE, null);
        } catch (_) {}
    }

    _onFocusChanged() {
        const window = global.display.focus_window;
        this._watchFocus(window);
        const app = window ? this._tracker.get_window_app(window) : null;
        const provider = providerForWindow([
            app?.get_id(),
            window?.get_wm_class(),
            window?.get_wm_class_instance(),
            window?.get_gtk_application_id(),
        ], window?.get_title() ?? '');

        const popup = this._isPopupWindow(window);
        const state = focusState(this._lastProvider, provider, popup, this._focus, !this._focusInitialized);
        this._focusInitialized = true;
        this._focus = state.focused;
        this._writeCurrent(this._focus);
        this._lastProvider = state.lastProvider;
        if (provider) {
            try {
                GLib.mkdir_with_parents(this._placementDir.get_path(), 0o700);
                this._placementDir.get_child('provider').replace_contents(
                    new TextEncoder().encode(provider), null, false, Gio.FileCreateFlags.PRIVATE, null);
            } catch (_) {}
        }
        this._render();
        this._queuePlacement();
    }

    _queueSnapshot() {
        if (this._snapshotDebounce)
            GLib.source_remove(this._snapshotDebounce);
        this._snapshotDebounce = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 160, () => {
            this._snapshotDebounce = 0;
            this._readSnapshot();
            return GLib.SOURCE_REMOVE;
        });
    }

    _readSnapshot() {
        try {
            const [, bytes] = this._snapshotFile.load_contents(null);
            const snapshot = JSON.parse(new TextDecoder().decode(bytes));
            this._quotas = quotasFromSnapshot(snapshot, Date.now(), this._settings);
            this._recentSessions = Array.isArray(snapshot?.recentSessions) ? snapshot.recentSessions : [];
        } catch (_error) {
            this._quotas = new Map();
            this._recentSessions = [];
        this._quotaWidth = 0;
        this._auxWidth = 0;
        }
        this._render();
    }

    _watchDock(dock) {
        if (this._dock === dock) return;
        for (const [object, id] of this._dockSignals ?? [])
            object.disconnect(id);
        this._dock = dock;
        this._dockSignals = [];
        this._lastVisibleDockBounds = null;
        this._lastVisibleDockKey = null;
        if (!dock) return;
        for (const object of [dock, dock._slider, dock._box, dock.dash?._background, dock.dash?._container].filter(Boolean)) {
            this._dockSignals.push([object, object.connect('notify::allocation', () => this._queuePlacement())]);
        }
        if (dock.dash?._background) {
            this._dockSignals.push([
                dock.dash._background,
                dock.dash._background.connect('style-changed', () => this._queuePlacement()),
            ]);
        }
        this._dockSignals.push([dock, dock.connect('destroy', () => {
            this._dock = null;
            this._dockSignals = [];
            this._lastVisibleDockBounds = null;
            this._lastVisibleDockKey = null;
            this._queuePlacement();
        })]);
    }

    _actorBounds(actor, subtractMargins = false) {
        if (!actor?.mapped || !actor.has_allocation()) return null;
        const [x, y] = actor.get_transformed_position();
        const [width, height] = actor.get_transformed_size();
        if (!Number.isFinite(x) || !Number.isFinite(y) || width <= 0 || height <= 0) return null;
        let left = 0;
        let right = 0;
        let top = 0;
        let bottom = 0;
        if (subtractMargins && typeof actor.get_theme_node === 'function') {
            try {
                const node = actor.get_theme_node();
                left = node.get_margin(St.Side.LEFT) || 0;
                right = node.get_margin(St.Side.RIGHT) || 0;
                top = node.get_margin(St.Side.TOP) || 0;
                bottom = node.get_margin(St.Side.BOTTOM) || 0;
            } catch (_error) {
                // Ignore if theme node is not ready yet
            }
        }
        const x1 = Math.round(x + left);
        const x2 = Math.round(x + width - right);
        const y1 = Math.round(y + top);
        const y2 = Math.round(y + height - bottom);
        if (x2 <= x1 || y2 <= y1) return null;
        return {x1, x2, y1, y2};
    }

    _dockBounds(dock, monitor) {
        if (!dock) return null;
        const bottom = monitor.y + monitor.height;
        const key = `${monitor.x},${monitor.y},${monitor.width},${monitor.height}`;
        const isVisibleOnMonitor = b =>
            b && b.y2 > monitor.y && b.y1 < bottom && b.y2 <= bottom + 2;

        const bg = this._actorBounds(dock.dash?._background, true);
        if (isVisibleOnMonitor(bg)) {
            this._lastVisibleDockBounds = bg;
            this._lastVisibleDockKey = key;
            return bg;
        }

        const boxActor = this._actorBounds(dock._box, true);
        if (isVisibleOnMonitor(boxActor)) {
            this._lastVisibleDockBounds = boxActor;
            this._lastVisibleDockKey = key;
            return boxActor;
        }

        if (this._lastVisibleDockBounds && this._lastVisibleDockKey === key)
            return this._lastVisibleDockBounds;

        const box = dock.staticBox;
        if (box && box.x2 > box.x1 && box.y2 > box.y1) {
            return {
                x1: Math.round(box.x1),
                x2: Math.round(box.x2),
                y1: Math.round(box.y1),
                y2: Math.round(box.y2),
            };
        }
        return null;
    }

    _contentMinHeight() {
        let childMax = 0;
        for (const actor of [this._indicator, this._auxIndicator]) {
            if (!actor) continue;
            for (const child of actor.get_children()) {
                try {
                    const [, natH] = child.get_preferred_height(-1);
                    if (Number.isFinite(natH) && natH > childMax)
                        childMax = natH;
                } catch (_error) {}
            }
        }
        let chromeV = 10;
        try {
            const node = this._indicator?.get_theme_node?.();
            if (node) {
                chromeV = node.get_vertical_padding()
                    + node.get_border_width(St.Side.TOP)
                    + node.get_border_width(St.Side.BOTTOM);
            }
        } catch (_error) {}
        return childMax > 0 ? Math.max(44, Math.ceil(childMax + chromeV)) : 44;
    }

    _syncDockRadius(dock, height) {
        let rawRadius = null;
        try {
            const node = dock?.dash?._background?.get_theme_node?.();
            if (node)
                rawRadius = node.get_border_radius(St.Corner.TOPLEFT);
        } catch (_error) {}
        const radius = adaptiveBorderRadius(rawRadius, height);
        if (radius === this._appliedRadius) return;
        this._appliedRadius = radius;
        const style = radius === null ? null : `border-radius: ${radius}px;`;
        this._indicator?.set_style(style);
        this._auxIndicator?.set_style(style);
    }

    _queuePlacement() {
        if (this._layoutIdle || !this._indicator) return;
        this._layoutIdle = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._layoutIdle = 0;
            this._updatePlacement();
            return GLib.SOURCE_REMOVE;
        });
    }

    _updatePlacement() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor) return;
        const dock = Main.layoutManager.uiGroup.get_children().find(actor =>
            actor.name === 'dashtodockContainer' &&
            actor.monitorIndex === Main.layoutManager.primaryIndex &&
            actor._position === St.Side.BOTTOM);
        this._watchDock(dock ?? null);
        const workArea = Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex);
        const minHeight = this._contentMinHeight();
        this._slots = slotsForDock(monitor, this._dockBounds(dock, monitor), {workArea, minHeight});

        if (this._settings.showDockWidget === false) {
            this._indicator.hide();
            this._auxIndicator.hide();
            return;
        }

        const ids = visibleProviders(this._focus, this._lastProvider, this._settings);
        const activeSide = this._drag?.side ?? this._settings.quotaSide;
        const desiredQuotaWidth = 960;

        if (!ids.length) {
            if (this._appliedRadius !== null) {
                this._appliedRadius = null;
                this._indicator.set_style(null);
                this._auxIndicator.set_style(null);
            }
            const box = placementForSide(this._slots, activeSide, 120);
            this._indicator.set_position(box.x, box.y + box.height - 4);
            this._indicator.set_size(Math.min(box.width, 120), 4);
            this._indicator.show();
            this._auxIndicator.hide();
            return;
        }

        this._syncDockRadius(dock ?? null, this._slots.height);

        let nextQWidth = 0;
        let nextAWidth = 0;
        if (this._settings.splitDock) {
            const {quota, aux} = splitPlacements(this._slots, activeSide, desiredQuotaWidth);
            nextQWidth = quota.width;
            this._indicator.set_position(quota.x, quota.y);
            this._indicator.set_size(quota.width, quota.height);
            this._indicator.show();
            if (aux) {
                nextAWidth = aux.width;
                this._auxIndicator.set_position(aux.x, aux.y);
                this._auxIndicator.set_size(aux.width, aux.height);
                this._auxIndicator.show();
            } else {
                this._auxIndicator.hide();
            }
        } else {
            const box = placementForSide(this._slots, activeSide, desiredQuotaWidth);
            nextQWidth = box.width;
            this._indicator.set_position(box.x, box.y);
            this._indicator.set_size(box.width, box.height);
            this._indicator.show();
            this._auxIndicator.hide();
        }
        if (this._quotaWidth !== nextQWidth || this._auxWidth !== nextAWidth) {
            this._quotaWidth = nextQWidth;
            this._auxWidth = nextAWidth;
            this._render();
        }
    }

    _render() {
        if (!this._indicator || !this._auxIndicator) return;
        if (this._settings.showDockWidget === false) {
            this._indicator.hide();
            this._auxIndicator.hide();
            return;
        }
        this._indicator.destroy_all_children();
        this._auxIndicator.destroy_all_children();

        const ids = visibleProviders(this._focus, this._lastProvider, this._settings);
        if (!ids.length) {
            this._indicator.add_style_class_name('quota-pulse-collapsed');
            return;
        }
        this._indicator.remove_style_class_name('quota-pulse-collapsed');

        const renderQuotaTier = (tier) => {
            this._indicator.destroy_all_children();
            ids.forEach((id, idx) => {
                if (idx > 0)
                    this._indicator.add_child(new St.Widget({style_class: 'qw-sep', y_expand: true}));
                this._indicator.add_child(this._quotaUnit(id, tier));
            });
        };
        const maxW = this._quotaWidth || 0;
        for (const tier of ['full', 'compact', 'ultra']) {
            renderQuotaTier(tier);
            if (maxW <= 0) break;
            const [, natW] = this._indicator.get_preferred_width(-1);
            if (natW <= maxW) break;
        }

        const leadId = ids[0];
        const leadProvider = this._quotas.get(leadId);
        const actInfo = compactSessionActivity(this._recentSessions, this._settings, leadId, leadProvider);
        const tempInfo = compactTempLines(leadProvider?.activity, this._settings);

        if ((this._auxWidth || 0) >= 440) {
            this._auxIndicator.add_child(this._activityBlock(actInfo));

            this._auxIndicator.add_child(new St.Widget({style_class: 'qw-sep', y_expand: true}));

            const rightLines = new St.BoxLayout({vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'qw-act-lines'});
            rightLines.add_child(label(tempInfo.top, tempInfo.warn ? 'qw-act-top qw-warn-text' : 'qw-act-top'));
            rightLines.add_child(label(tempInfo.bot, 'qw-act-bot qw-muted'));
            this._auxIndicator.add_child(rightLines);
        } else {
            const isAct = this._settings.rightWidgetMode === 'activity';
            const pager = new St.Button({
                style_class: 'qw-pager qw-muted',
                label: isAct ? '1/2' : '2/2',
                y_align: Clutter.ActorAlign.CENTER,
            });
            pager.connect('clicked', () => {
                this._saveSettings({rightWidgetMode: isAct ? 'temp' : 'activity'});
            });
            this._auxIndicator.add_child(pager);

            if (isAct) {
                this._auxIndicator.add_child(this._activityBlock(actInfo));
            } else {
                const lines = new St.BoxLayout({vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'qw-act-lines'});
                lines.add_child(label(tempInfo.top, tempInfo.warn ? 'qw-act-top qw-warn-text' : 'qw-act-top'));
                lines.add_child(label(tempInfo.bot, 'qw-act-bot qw-muted'));
                this._auxIndicator.add_child(lines);
            }
        }
    }

    _activityBlock(actInfo) {
        const box = new St.BoxLayout({x_expand: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'qw-act-box'});
        const glyph = PROVIDER_GLYPHS[actInfo.provider] ?? '●';
        const badgeCls = `qw-act-badge qw-p-${actInfo.provider || 'codex'} qw-st-${actInfo.status || 'idle'}`;
        box.add_child(label(glyph, badgeCls));

        const lines = new St.BoxLayout({vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'qw-act-lines'});
        const topCls = actInfo.working
            ? 'qw-act-top qw-live-text'
            : actInfo.warn
                ? 'qw-act-top qw-warn-text'
                : 'qw-act-top';
        lines.add_child(label(actInfo.top, topCls));
        lines.add_child(label(actInfo.bot, 'qw-act-bot qw-muted'));
        box.add_child(lines);
        return box;
    }

    _quotaUnit(id, tier = 'full') {
        const wide = tier === 'full';
        const quota = this._quotas.get(id);
        const unit = new St.BoxLayout({style_class: 'qw-unit', x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        const markCls = id === this._focus ? 'qw-mark qw-mark-hot' : 'qw-mark';
        const nameText = wide ? (PROVIDER_NAMES[id] ?? id) : (PROVIDER_CODES[id] ?? id.toUpperCase().slice(0, 3));
        unit.add_child(label(nameText, wide ? `${markCls} qw-mark-wide` : markCls));

        const rows = new St.BoxLayout({vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'qw-rows'});
        const windows = Array.isArray(quota?.windows)
            ? quota.windows.filter(w => Number.isFinite(w?.percentRemaining))
            : [];

        if (!windows.length) {
            rows.add_child(label('No data', 'qw-act-top qw-muted'));
            rows.add_child(label(id === 'antigravity' ? 'CLI agy /usage' : (PROVIDER_NAMES[id] ?? id), 'qw-act-bot qw-muted'));
        } else {
            for (const limit of windows.slice(0, 2))
                rows.add_child(this._limitRow(limit, tier));
        }
        unit.add_child(rows);
        return unit;
    }

    _limitRow(limit, tier = 'full') {
        const wide = tier === 'full';
        const ultra = tier === 'ultra';
        const rem = Math.max(0, Math.min(100, limit.percentRemaining));
        const usedMode = this._settings.usageDisplay === 'used';
        const displayPct = Math.round(usedMode ? 100 - rem : rem);
        const shortName = wide
            ? (limit.id === 'session' ? 'Session' : limit.id === 'weekly' ? 'Weekly' : limit.id)
            : (limit.id === 'session' ? '5H' : limit.id === 'weekly' ? 'WK' : limit.id.slice(0, 2).toUpperCase());
        const resetTxt = ultra ? '' : formatReset(limit.resetsAt, this._settings.resetDisplay);
        const caption = resetTxt ? `${shortName} ${resetTxt}` : shortName;
        const pacing = this._settings.showPacing ? pacingFraction(limit.id, limit.resetsAt, this._settings.usageDisplay) : null;
        const isPaper = this._settings.theme === 'paper';

        const row = new St.BoxLayout({style_class: 'qw-limit-row', x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        row.add_child(label(caption, wide ? 'qw-key qw-key-wide' : 'qw-key'));

        if (!ultra) {
            const track = new St.DrawingArea({style_class: 'qw-track', x_expand: true, y_align: Clutter.ActorAlign.CENTER});
            track.connect('repaint', area => {
                const [w, h] = area.get_surface_size();
                const cr = area.get_context();
                const barY = Math.max(1, Math.floor((h - 5) / 2));
                const barH = Math.min(5, h - 2);

                // Track background
                if (isPaper) cr.setSourceRGBA(0.09, 0.09, 0.11, 0.14);
                else cr.setSourceRGBA(1, 1, 1, 0.12);
                cr.rectangle(0, barY, w, barH);
                cr.fill();

                // Fill color based on remaining health
                const lowCrit = this._settings.lowQuotaPercent ?? 20;
                const lowWarn = Math.min(100, lowCrit + 15);
                const color = rem < lowCrit
                    ? [0.94, 0.27, 0.27]
                    : rem < lowWarn
                        ? [0.98, 0.45, 0.09]
                        : isPaper
                            ? [0.15, 0.15, 0.17]
                            : [0.89, 0.89, 0.91];
                cr.setSourceRGBA(...color, 1);
                cr.rectangle(0, barY, (w * displayPct) / 100, barH);
                cr.fill();

                // Pacing needle
                if (Number.isFinite(pacing)) {
                    const px = Math.max(1, Math.min(w - 2, Math.round((w * pacing) / 100)));
                    if (isPaper) cr.setSourceRGBA(0.04, 0.04, 0.05, 0.95);
                    else cr.setSourceRGBA(1, 1, 1, 0.95);
                    cr.rectangle(px, 0, 1.5, h);
                    cr.fill();
                }
                cr.$dispose();
            });
            row.add_child(track);
        }

        const lowCrit = this._settings.lowQuotaPercent ?? 20;
        const lowWarn = Math.min(100, lowCrit + 15);
        const pctCls = rem < lowCrit ? 'qw-pct qw-pct-crit' : rem < lowWarn ? 'qw-pct qw-pct-warn' : 'qw-pct';
        row.add_child(label(`${displayPct}%`, pctCls));
        return row;
    }

    _isPopupWindow(window) {
        if (!window) return false;
        const appId = window.get_gtk_application_id() ?? this._tracker.get_window_app(window)?.get_id();
        return isPopupWindow(appId, window.get_wm_class());
    }

    _panelIsVisible() {
        return global.get_window_actors().some(actor => {
            const window = actor.get_meta_window();
            return this._isPopupWindow(window) && !window.is_hidden() && window.showing_on_its_workspace();
        });
    }

    _setPanelVisibility(visible) {
        try { Gio.Subprocess.new(['/usr/bin/quota-pulse', visible ? '--show-popup' : '--hide-popup'], Gio.SubprocessFlags.NONE); }
        catch (_error) { console.error('Quota Pulse: thiếu launcher local'); }
    }
}
