import {QuickActions} from './quick.mjs';
import {quotaRing, quotaTrack} from './draw.mjs';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
    DEFAULT_SETTINGS,
    densityTiers,
    dockPalette,
    dockRingGeometry,
    previewPosition,
    quotaPreview,
    dockPercent,
    dockQuotaLabel,
    dockWindows,
    dockCaption,
    widgetMonitor,
    adaptiveBorderRadius,
    barPlacement,
    collapsedPlacement,
    compactSessionActivity,
    compactTempLines,
    dockActorBounds,
    dockOnMonitor,
    fitMinimal,
    focusState,
    formatReset,
    isPopupWindow,
    isRunning,
    normalizeSettings,
    pacingFraction,
    placementForSide,
    providerForWindow,
    quotasFromSnapshot,
    quotaState,
    quotaTone,
    sideAtPoint,
    sideForm,
    sideProviders,
    snapshotIsFresh,
    slotsForDock,
    splitPlacements,
    spokenQuota,
    topDockInset,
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

const DOCK_EDGES = {
    [St.Side.TOP]: 'top', [St.Side.BOTTOM]: 'bottom',
    [St.Side.LEFT]: 'left', [St.Side.RIGHT]: 'right',
};

const DRAG_THRESHOLD = 8;
const ACTOR_ADDED = GObject.signal_lookup('child-added', Clutter.Actor.$gtype) ? 'child-added' : 'actor-added';
const ACTOR_REMOVED = ACTOR_ADDED === 'child-added' ? 'child-removed' : 'actor-removed';

function label(text, styleClass) {
    const actor = new St.Label({text, style_class: styleClass, y_align: Clutter.ActorAlign.CENTER});
    actor.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    return actor;
}

// Kích thước ưa thích bằng 0 để không đổi cỡ Dock/icon. Hộp cấp phát chỉ ôm
// nhóm vòng: DND dùng PickMode.ALL nên cả actor không reactive cũng bị chọn.
const DockRings = GObject.registerClass(class DockRings extends St.Widget {
    _init() {
        super._init({x_expand: true, y_expand: true, clip_to_allocation: true});
        this.group = new St.BoxLayout({vertical: true, reactive: true, track_hover: true});
        this.add_child(this.group);
    }

    vfunc_get_preferred_width() { return [0, 0]; }
    vfunc_get_preferred_height() { return [0, 0]; }

    setGeometry(geometry) {
        const signature = JSON.stringify(geometry);
        if (signature === this._signature) return;
        this._signature = signature;
        this.geometry = geometry;
        this.queue_relayout();
    }

    vfunc_allocate(box) {
        const g = this.geometry ?? {x: 0, y: 0, width: 0, height: 0};
        this.set_allocation(new Clutter.ActorBox({
            x1: box.x1 + g.x, y1: box.y1 + g.y,
            x2: box.x1 + g.x + g.width, y2: box.y1 + g.y + g.height,
        }));
        this.group.allocate(new Clutter.ActorBox({
            x1: 0, y1: 0, x2: g.width, y2: g.height,
        }));
    }
});

export default class QuotaWidgetDock extends Extension {
    enable() {
        this._disabling = false;
        this._interface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        try { Gio.Subprocess.new(['/usr/bin/quota-pulse', '--start-producer'], Gio.SubprocessFlags.NONE); }
        catch (_error) { console.error('Quota Pulse: không khởi động được producer'); }

        this._settingsDir = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_config_dir(), 'quota-pulse']));
        this._settingsFile = this._settingsDir.get_child('settings.json');
        this._alertFile = this._settingsDir.get_child('alerts.json');
        this._placementDir = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_config_dir(), 'quota-pulse-dock']));
        this._settings = this._loadSettings();

        this._indicator = this._makeChromeActor('QuotaWidget');
        this._auxIndicator = this._makeChromeActor('QuotaWidgetActivity');
        this._indicator.connect('event', (_actor, event) => this._onPointer(event, 'quota'));
        this._auxIndicator.connect('event', (_actor, event) => this._onPointer(event, 'aux'));

        this._quotas = new Map();
        this._recentSessions = [];
        this._slots = null;
        this._form = '';
        this._preview = null;
        this._previewDelay = 0;
        this._indicator.connect('notify::hover', () => this._schedulePreview());
        this._quotaWidth = 0;
        this._auxWidth = 0;
        this._layoutIdle = 0;
        this._measureRetry = 0;
        this._measureAttempts = 0;
        this._snapshotDebounce = 0;
        this._settingsDebounce = 0;
        this._dock = null;
        this._dockSignals = [];
        this._ringDock = null;
        this._ringWatches = new Map();
        this._rings = null;
        this._lastVisibleDockBounds = null;
        this._lastVisibleDockKey = null;
        this._appliedStyle = undefined;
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
                if ([this._settingsFile, this._alertFile].some(f => file.equal(f) || other?.equal(f)))
                    this._queueSettings();
            });
        } catch (_error) {}

        const themeContext = St.ThemeContext.get_for_stage(global.stage);
        this._signals = [
            [global.display, global.display.connect('notify::focus-window', () => this._onFocusChanged())],
            [global.display, global.display.connect('window-entered-monitor', (_d, _index, win) => {
                if (win === global.display.focus_window && this._settings.dockMonitor === 'focus')
                    this._queuePlacement();
            })],
            [Main.overview, Main.overview.connect('showing', () => this._clearPreview())],
            [global.display, global.display.connect('workareas-changed', () => this._queuePlacement())],
            [Main.layoutManager, Main.layoutManager.connect('monitors-changed', () => this._queuePlacement())],
            [Main.layoutManager.panelBox, Main.layoutManager.panelBox.connect('notify::allocation', () => this._queuePlacement())],
            [Main.extensionManager, Main.extensionManager.connect('extension-state-changed', () => this._queuePlacement())],
            [themeContext, themeContext.connect('notify::scale-factor', () => this._queuePlacement())],
        ];
        // Ubuntu Dock có thể thêm actor sau tín hiệu extension-state-changed.
        for (const signal of [ACTOR_ADDED, ACTOR_REMOVED]) this._signals.push([
            Main.layoutManager.uiGroup, Main.layoutManager.uiGroup.connect(signal, (_group, actor) => {
                if (actor.name === 'dashtodockContainer') this._queuePlacement();
            }),
        ]);

        Main.layoutManager.addChrome(this._indicator, {affectsInputRegion: true, trackFullscreen: true});
        Main.layoutManager.addChrome(this._auxIndicator, {affectsInputRegion: true, trackFullscreen: true});
        this._applyTheme();
        this._onFocusChanged();
        this._readSnapshot();
        try {
            this._quick = new QuickActions(() => ({
                settings:this._settings, quotas:this._quotas, alerts:this._alerts, sessions:this._recentSessions,
                bar:this._form === 'top' && this._settings.showDockWidget ? this._ids() : [],
                theme:this._settings.appearance==='system' && this._interface.get_string('color-scheme')==='prefer-light'
                    ? 'paper' : this._settings.theme,
            }));
        } catch (error) { console.error('Quota Pulse Quick Actions',error); }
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

    _clearPreview() {
        if (this._previewDelay) GLib.source_remove(this._previewDelay);
        this._previewDelay = 0;
        if (this._preview) {
            Main.layoutManager.removeChrome(this._preview);
            this._preview.destroy();
            this._preview = null;
        }
    }

    _schedulePreview() {
        this._clearPreview();
        if (!this._settings.hoverPreview || !(this._form === 'rings' ? this._rings?.group : this._indicator)?.hover || this._drag) return;
        this._previewDelay = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 350, () => {
            this._previewDelay = 0;
            this._showPreview();
            return GLib.SOURCE_REMOVE;
        });
    }

    _ids() {
        return (this._form ? sideProviders : visibleProviders)(this._focus, this._lastProvider, this._settings);
    }

    _showPreview() {
        const actor = this._form === 'rings' ? this._rings?.group : this._indicator;
        const ids = this._ids();
        if (!this._settings.hoverPreview || !actor?.hover || !actor.visible || !ids.length ||
            this._drag || !this._workArea || Main.overview.visible) {
            this._clearPreview();
            return;
        }
        if (!this._preview) {
            this._preview = new St.BoxLayout({vertical: true, reactive: false});
            Main.layoutManager.addChrome(this._preview, {affectsInputRegion: false, trackFullscreen: true});
        }
        const preview = this._preview;
        preview.style_class = `qw-preview qw-theme-${this._widgetTheme}`;
        preview.destroy_all_children();
        for (const line of quotaPreview(ids, this._quotas, this._settings))
            preview.add_child(label(line, 'qw-preview-line'));
        preview.set_size(-1, -1);
        const width = Math.min(this._workArea.width, preview.get_preferred_width(-1)[1]);
        const height = Math.min(this._workArea.height, preview.get_preferred_height(width)[1]);
        preview.set_size(width, height);
        let bounds = actor;
        if (this._form === 'rings') {
            const [x, y] = actor.get_transformed_position();
            const [w, h] = actor.get_transformed_size();
            bounds = {x, y, width: w, height: h};
        }
        preview.set_position(...previewPosition(this._workArea, bounds, this._slots.edge, width, height));
    }

    disable() {
        this._disabling = true;
        this._quick?.destroy();
        this._quick = null;
        this._clearPreview();
        this._writeCurrent(null);
        this._finishDrag();
        for (const source of [this._measureRetry, this._layoutIdle, this._snapshotDebounce, this._settingsDebounce, this._snapshotPoll]) {
            if (source)
                GLib.source_remove(source);
        }
        this._layoutIdle = this._snapshotDebounce = this._settingsDebounce = this._snapshotPoll = 0;
        this._snapshotMonitor?.cancel();
        this._snapshotMonitor = null;
        this._settingsMonitor?.cancel();
        this._settingsMonitor = null;
        this._watchFocus(null);
        this._watchRingDock(null);
        this._watchDock(null);
        this._lastVisibleDockBounds = null;
        this._lastVisibleDockKey = null;
        this._appliedStyle = undefined;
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
            const [, bytes] = this._alertFile.load_contents(null);
            this._alerts = JSON.parse(new TextDecoder().decode(bytes));
        } catch (_error) {
            this._alerts = null;
        }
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
            this._clearPreview();
            this._applyTheme();
            this._render();
            this._queuePlacement();
            return GLib.SOURCE_REMOVE;
        });
    }

    _applyTheme(theme = this._settings.theme) {
        this._widgetTheme = theme;
        const cls = `qw-theme-${theme}`;
        for (const actor of [this._indicator, this._auxIndicator]) {
            if (!actor) continue;
            for (const t of ['qw-theme-obsidian', 'qw-theme-warm', 'qw-theme-blue', 'qw-theme-paper'])
                actor.remove_style_class_name(t);
            actor.add_style_class_name(cls);
        }
    }

    _onPointer(event, source) {
        const type = event.type();
        const ctrlHeld = (event.get_state() & Clutter.ModifierType.CONTROL_MASK) !== 0;

        if (type === Clutter.EventType.BUTTON_PRESS && event.get_button() === 1) {
            this._clearPreview();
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

        // Kéo nhanh có thể chỉ nhận được tọa độ đích ở sự kiện thả.
        const released = type === Clutter.EventType.BUTTON_RELEASE && event.get_button() === 1;
        if (type === Clutter.EventType.MOTION || released) {
            const [x, y] = event.get_coords();
            const allowDrag = !this._form && (this._drag.ctrlHeld || !this._settings.splitDock);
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
            if (!released) return Clutter.EVENT_STOP;
        }

        if (released) {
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
                .replace_contents(new TextEncoder().encode(provider ?? '\n'), null, false, Gio.FileCreateFlags.PRIVATE, null);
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
            const now = Date.now();
            this._quotas = quotasFromSnapshot(snapshot, now, this._settings);
            this._recentSessions = Array.isArray(snapshot?.recentSessions) ? snapshot.recentSessions : [];
            if (!snapshotIsFresh(snapshot, now, this._settings)) this._recentSessions = null;
        } catch (_error) {
            this._quotas = new Map();
            this._recentSessions = null;
        }
        this._render();
    }

    _watchDock(dock) {
        if (this._dock === dock) return;
        for (const [object, id] of this._dockSignals ?? [])
            object.disconnect(id);
        this._restoreTopMargin();
        this._dock = dock;
        this._dockSignals = [];
        this._lastVisibleDockBounds = null;
        this._lastVisibleDockKey = null;
        if (!dock) return;
        for (const object of [dock, dock._slider, dock._box, dock.dash?._background, dock.dash?._container].filter(Boolean)) {
            this._dockSignals.push([object, object.connect('notify::allocation', () => {
                this._measureAttempts = 0;
                this._queuePlacement();
            })]);
        }
        if (dock.dash?._background) {
            this._dockSignals.push([
                dock.dash._background,
                dock.dash._background.connect('style-changed', () => this._queuePlacement()),
            ]);
        }
        this._dockSignals.push([dock, dock.connect('destroy', () => {
            // Ubuntu Dock đã hủy dash và các con trước callback này. Chỉ bỏ
            // tham chiếu; không disconnect/destroy lại các GObject đã dispose.
            this._topMargin = null;
            this._dock = null;
            this._dockSignals = [];
            this._lastVisibleDockBounds = null;
            this._lastVisibleDockKey = null;
            if (this._ringDock === dock) {
                this._ringDock = null;
                this._ringWatches.clear();
                this._rings = null;
                this._ringRenderSignature = null;
            }
            this._clearPreview();
            this._queuePlacement();
        })]);
    }

    _destroyRings() {
        this._clearPreview();
        const rings = this._rings;
        this._rings = null;
        this._ringRenderSignature = null;
        rings?.destroy();
    }

    _watchRingDock(dock) {
        if (this._ringDock !== dock) {
            for (const [object, ids] of this._ringWatches)
                for (const id of ids) object.disconnect(id);
            this._ringWatches.clear();
            this._destroyRings();
            this._ringDock = dock;
        }
        if (!dock) return;
        const dash = dock.dash;
        const targets = new Map();
        const watch = (object, ...signals) => {
            if (object) targets.set(object, [...new Set([...(targets.get(object) ?? []), ...signals])]);
        };
        watch(dash, 'notify::allocation', 'icon-size-changed');
        watch(dash._background, 'notify::allocation', 'style-changed');
        for (const container of [dash._dashContainer, dash._boxContainer, dash._box])
            watch(container, 'notify::allocation', ACTOR_ADDED, ACTOR_REMOVED);
        watch(dash._scrollView, 'notify::allocation');
        watch(dash._scrollView?.get_vscroll_bar().get_adjustment(), 'notify::value');
        for (const item of [...dash._box.get_children(), dash._showAppsIcon])
            watch(item, 'notify::allocation', 'notify::visible', 'notify::parent');
        for (const [object, ids] of this._ringWatches) {
            if (targets.has(object)) continue;
            for (const id of ids) object.disconnect(id);
            this._ringWatches.delete(object);
        }
        for (const [object, signals] of targets) {
            if (this._ringWatches.has(object)) continue;
            const ids = signals.map(signal => object.connect(signal, () => this._queuePlacement()));
            if (object instanceof Clutter.Actor) ids.push(object.connect('destroy', () => {
                if (object === dash) {
                    // destroy của dash chạy trước khi các con bị hủy.
                    // Adjustment không có destroy: tháo lúc nó còn sống.
                    for (const [source, sourceIds] of this._ringWatches) {
                        if (source instanceof Clutter.Actor) continue;
                        for (const id of sourceIds) source.disconnect(id);
                        this._ringWatches.delete(source);
                    }
                }
                this._ringWatches.delete(object);
                this._queuePlacement();
            }));
            this._ringWatches.set(object, ids);
        }
    }

    _ringGeometry(dock) {
        const dash = dock?.dash;
        if (!dash?.has_allocation()) return null;
        const [dx, dy] = dash.get_transformed_position();
        const [dw, dh] = dash.get_transformed_size();
        if (!dw || !dh) return null;
        // Cùng hệ tọa độ dash nên trượt tự ẩn không làm thay đổi geometry.
        const bounds = actor => {
            if (!actor?.has_allocation()) return null;
            const [x, y] = actor.get_transformed_position();
            const [w, h] = actor.get_transformed_size();
            return {x1: Math.round((x - dx) * dash.width / dw), y1: Math.round((y - dy) * dash.height / dh),
                x2: Math.round((x + w - dx) * dash.width / dw), y2: Math.round((y + h - dy) * dash.height / dh)};
        };
        const viewport = bounds(dash._scrollView);
        if (!viewport) return null;
        const clipped = actor => {
            const b = bounds(actor);
            if (!b) return null;
            return {x1: Math.max(b.x1, viewport.x1), x2: Math.min(b.x2, viewport.x2),
                y1: Math.max(b.y1, viewport.y1), y2: Math.min(b.y2, viewport.y2)};
        };
        const items = [];
        for (const item of dash._box.get_children().filter(a => a.visible)) {
            const b = clipped(item);
            if (!b) return null;
            if (b.x2 > b.x1 && b.y2 > b.y1) items.push(b);
        }
        const apps = dash._showAppsIcon;
        let showApps = apps?.visible ? (apps.get_parent() === dash._boxContainer ? clipped(apps) : bounds(apps)) : null;
        if (apps?.visible && !showApps) return null;
        if (showApps && (showApps.x2 <= showApps.x1 || showApps.y2 <= showApps.y1)) showApps = null;
        return dockRingGeometry({background: bounds(dash._background), items, showApps,
            iconSize: dash.iconSize, scaleFactor: St.ThemeContext.get_for_stage(global.stage).scale_factor,
            agentCount: sideProviders(this._focus, this._lastProvider, this._settings).length,
            ringsShown: this._form === 'rings' && !!this._rings});
    }

    _restoreTopMargin() {
        const saved = this._topMargin;
        this._topMargin = null;
        if (saved && saved.slider.margin_top === saved.base + saved.inset)
            saved.slider.margin_top = saved.base;
    }

    _syncTopMargin(dock, monitor, panel) {
        // Ubuntu Dock 90 có thể bỏ sót panel khi màn hình chính lệch gốc.
        // Chỉnh lề của slider để GNOME dành đủ chỗ cho cả cửa sổ và Dock.
        const slider = dock?._slider;
        if (!slider || dock._position !== St.Side.TOP ||
            !panel || this._settings.showDockWidget === false) {
            this._restoreTopMargin();
            return;
        }
        if (slider.slide_x < 1 || !slider.has_allocation()) return;
        const box = dockActorBounds(dock._box);
        if (!box) return;
        const saved = this._topMargin;
        const current = slider.margin_top;
        const applied = saved && current === saved.base + saved.inset ? saved.inset : 0;
        const inset = topDockInset(monitor, panel, box, applied);
        const base = current - applied;
        this._topMargin = inset ? {slider, base, inset} : null;
        if (inset !== applied) slider.margin_top = base + inset;
    }

    _dockBounds(dock, monitor) {
        if (!dock) return null;
        const key = `${dock._position},${monitor.x},${monitor.y},${monitor.width},${monitor.height}`;
        const isVisibleOnMonitor = b => dockOnMonitor(b, monitor, DOCK_EDGES[dock._position]);

        const bg = dockActorBounds(dock.dash?._background);
        // Khi đổi cỡ icon, tín hiệu allocation có thể tới trước khi nền được vẽ lại.
        if (!bg && dock.mapped && !this._measureRetry && this._measureAttempts < 4) {
            this._measureAttempts++;
            this._measureRetry = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 80, () => {
                this._measureRetry = 0;
                this._queuePlacement();
                return GLib.SOURCE_REMOVE;
            });
        }
        if (isVisibleOnMonitor(bg)) {
            this._measureAttempts = 0;
            this._lastVisibleDockBounds = bg;
            this._lastVisibleDockKey = key;
            return bg;
        }

        const boxActor = dockActorBounds(dock._box);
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

    _syncDockStyle(dock, height) {
        let rawRadius = null;
        let palette = null;
        try {
            const node = dock?.dash?._background?.get_theme_node?.();
            if (node) {
                rawRadius = node.get_border_radius(St.Corner.TOPLEFT);
                if (this._settings.syncDockTheme)
                    palette = dockPalette(node.get_background_color());
            }
        } catch (_error) {}
        // Dock cao hết màn hình có góc vuông, còn thanh ở đáy đứng riêng nên giữ góc bo của nó.
        const radius = this._form ? null : adaptiveBorderRadius(rawRadius, height);
        const light=this._settings.appearance==='system' && this._interface.get_string('color-scheme')==='prefer-light';
        const theme = palette?.theme ?? (light?'paper':this._settings.theme);
        if (theme !== this._widgetTheme) {
            this._applyTheme(theme);
            this._render();
        }
        const style = ((radius === null ? '' : `border-radius: ${radius}px;`) +
            (palette ? `background-color: ${palette.background};` : '')) || null;
        if (style === this._appliedStyle) return;
        this._appliedStyle = style;
        this._indicator?.set_style(style);
        this._auxIndicator?.set_style(style);
    }

    _queuePlacement() {
        if (this._disabling || this._layoutIdle || !this._indicator) return;
        this._layoutIdle = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._layoutIdle = 0;
            this._updatePlacement();
            return GLib.SOURCE_REMOVE;
        });
    }

    _updatePlacement() {
        const layout = Main.layoutManager;
        const index = widgetMonitor(this._settings.dockMonitor, layout.primaryIndex,
            global.display.focus_window?.get_monitor(), layout.monitors.length);
        const monitor = layout.monitors[index];
        if (!monitor) return;
        const docks = Main.layoutManager.uiGroup.get_children().filter(actor =>
            actor.name === 'dashtodockContainer' && DOCK_EDGES[actor._position]);
        const dock = docks.find(actor => actor.monitorIndex === index);
        this._watchDock(dock ?? null);
        const edge = DOCK_EDGES[dock?._position];
        const workArea = layout.getWorkAreaForMonitor(index);
        this._workArea = workArea;
        const panel = index === layout.primaryIndex ? dockActorBounds(layout.panelBox) : null;
        this._syncTopMargin(dock, monitor, panel);
        const panelBottom = panel?.y2;
        // Dock có thể nằm ở màn hình khác với widget. Dạng hiển thị theo cạnh của Dock,
        // nếu không số trên thanh GNOME sẽ mất khi đổi màn hình.
        let form = this._settings.sideDock === 'dock' && !edge ? 'top'
            : sideForm(edge ?? DOCK_EDGES[docks[0]?._position], this._settings);
        const wantsRings = form === 'rings' && this._settings.showDockWidget !== false;
        this._watchRingDock(wantsRings ? dock : null);
        const geometry = wantsRings ? this._ringGeometry(dock) : null;
        if (form === 'rings' && !geometry) form = 'top';
        if (form !== 'rings' && this._rings) this._destroyRings();
        if (form !== this._form) {
            this._form = form;
            this._widgetHeight = 0;
            this._clearPreview();
            this._finishDrag();
            this._render();
        }
        if (form === 'rings') {
            this._slots = {edge};
            this._indicator.hide();
            this._auxIndicator.hide();
            if (!this._rings) {
                const rings = new DockRings();
                this._rings = rings;
                rings.connect('destroy', () => {
                    if (this._rings !== rings) return;
                    this._rings = null;
                    this._ringRenderSignature = null;
                    this._clearPreview();
                    this._queuePlacement();
                });
                rings.group.connect('notify::hover', () => this._schedulePreview());
                dock.dash.add_child(rings);
            }
            this._rings.setGeometry(geometry);
            this._renderRings();
            if (this._preview) this._showPreview();
            return;
        }
        // Cả khi về thanh trên vẫn theo dõi icon để biết lúc nào Dock đủ chỗ.
        if (wantsRings) {
            this._slots = {edge};
            this._indicator.hide();
            this._auxIndicator.hide();
            return;
        }
        const minHeight = this._contentMinHeight();
        this._slots = slotsForDock(monitor, this._dockBounds(dock, monitor), {edge, workArea, panelBottom, minHeight});

        if (this._settings.showDockWidget === false || form === 'top') {
            this._indicator.hide();
            this._auxIndicator.hide();
            return;
        }

        const ids = this._ids();
        if (form === 'bottom') {
            if (ids.length) this._syncDockStyle(dock, this._slots.height);
            this._renderBar(ids);
            return;
        }
        const activeSide = this._drag?.side ?? this._settings.quotaSide;
        if (!ids.length) {
            this._appliedStyle = null;
            this._indicator.set_style(null);
            this._auxIndicator.set_style(null);
            const box = collapsedPlacement(this._slots, activeSide);
            this._indicator.set_position(box.x, box.y);
            this._indicator.set_size(box.width, box.height);
            this._indicator.show();
            this._auxIndicator.hide();
            return;
        }

        this._syncDockStyle(dock ?? null, this._slots.height);
        const {quota, aux} = this._settings.splitDock
            ? splitPlacements(this._slots, activeSide)
            : {quota: placementForSide(this._slots, activeSide)};
        const place = (actor, box) => {
            if (!box) {
                actor.hide();
                return 0;
            }
            actor.set_position(box.x, box.y);
            actor.set_size(box.width, box.height);
            actor.show();
            return box.width;
        };
        const mini = densityTiers(this._settings.dockDensity, this._slots.height)[0] === 'minimal';
        const quotaWidth = place(this._indicator, mini ? fitMinimal(quota, 24 + 72 * ids.length) : quota);
        const auxWidth = place(this._auxIndicator, mini ? fitMinimal(aux, 206) : aux);
        if (this._preview) this._showPreview();
        if (this._widgetHeight !== this._slots.height ||
            this._quotaWidth !== quotaWidth || this._auxWidth !== auxWidth) {
            this._widgetHeight = this._slots.height;
            this._quotaWidth = quotaWidth;
            this._auxWidth = auxWidth;
            this._render();
        }
    }

    _render() {
        this._quick?.refresh();
        if (!this._indicator || !this._auxIndicator) return;
        if (this._form === 'rings') {
            this._renderRings();
            this._queuePlacement();
            return;
        }
        if (this._ringDock) this._queuePlacement();
        if (this._settings.showDockWidget === false || this._form === 'top') {
            this._indicator.hide();
            this._auxIndicator.hide();
            return;
        }
        if (this._preview) this._showPreview();
        this._indicator.remove_style_class_name('qw-minimal');
        this._indicator.destroy_all_children();
        this._auxIndicator.destroy_all_children();
        this._indicator.remove_style_class_name('qw-bar');
        this._indicator.accessible_name = 'QuotaWidget';

        const ids = this._ids();
        if (this._form === 'bottom') {
            this._renderBar(ids);
            return;
        }
        if (!ids.length) {
            this._indicator.add_style_class_name('quota-pulse-collapsed');
            return;
        }
        this._indicator.remove_style_class_name('quota-pulse-collapsed');

        this._horizontalQuota(ids);

        const leadId = ids[0];
        const leadProvider = this._quotas.get(leadId);
        const actInfo = compactSessionActivity(this._recentSessions, this._settings, leadId, leadProvider);
        const temp = compactTempLines(actInfo.session, this._settings);

        if (this._settings.dockDensity === 'minimal' || this._widgetHeight < 46) {
            const state = actInfo.statusLabel ?? '—';
            const text = `${PROVIDER_CODES[actInfo.provider]} · ${state} · ${temp.state}`;
            const item = label(text, 'qw-minimal-value');
            item.x_expand = true;
            this._auxIndicator.add_child(item);
        } else if ((this._auxWidth || 0) >= 440) {
            this._auxIndicator.add_child(this._activityBlock(actInfo));

            this._auxIndicator.add_child(new St.Widget({style_class: 'qw-sep', y_expand: true}));

            this._auxIndicator.add_child(this._tempBlock(temp));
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
                this._auxIndicator.add_child(this._tempBlock(temp));
            }
        }
    }

    _renderRings() {
        const overlay = this._rings;
        const g = overlay?.geometry;
        if (!g) return;
        if (this._settings.showDockWidget === false) {
            overlay.hide();
            return;
        }
        const s = this._settings;
        let palette = null;
        try { palette = dockPalette(this._ringDock.dash._background.get_theme_node().get_background_color()); }
        catch (_) {}
        const light = s.appearance === 'system' && this._interface.get_string('color-scheme') === 'prefer-light';
        const theme = s.syncDockTheme && palette ? palette.theme : light ? 'paper' : s.theme;
        const states = this._ids().map(id => ({...quotaState(id, this._quotas.get(id), s, this._alerts),
            running: isRunning(id, this._recentSessions)}));
        const signature = JSON.stringify([g, theme, s.language, s.usageDisplay, states]);
        // Không dựng lại actor vì allocation của chính lớp phủ. Geometry và dữ
        // liệu không đổi thì không queue_relayout: tín hiệu không thể tự lặp.
        if (signature === this._ringRenderSignature) return;
        this._ringRenderSignature = signature;
        if (theme !== this._widgetTheme) this._applyTheme(theme);
        overlay.style_class = `qw-rings qw-theme-${theme}`;
        overlay.group.set_style(`spacing: ${g.spacing / St.ThemeContext.get_for_stage(global.stage).scale_factor}px;`);
        overlay.group.destroy_all_children();
        for (const state of states) {
            const {id, tight, windows, running} = state;
            const button = new St.Button({style_class: 'qw-ring-button', can_focus: true,
                accessible_name: spokenQuota(state, running, s)});
            const activate = () => {
                this._clearPreview();
                this._setPanelVisibility(!this._panelIsVisible());
            };
            button.connect('clicked', activate);
            let keyDown = false;
            const activationKey = event => [Clutter.KEY_Return, Clutter.KEY_KP_Enter, Clutter.KEY_space].includes(event.get_key_symbol());
            button.connect('key-press-event', (_actor, event) => {
                if (!activationKey(event)) return Clutter.EVENT_PROPAGATE;
                keyDown = true;
                return Clutter.EVENT_STOP;
            });
            button.connect('key-release-event', (_actor, event) => {
                if (!activationKey(event)) return Clutter.EVENT_PROPAGATE;
                if (keyDown) activate();
                keyDown = false;
                return Clutter.EVENT_STOP;
            });
            button.connect('key-focus-out', () => { keyDown = false; });
            const column = new St.BoxLayout({vertical: true});
            const face = new St.Widget({layout_manager: new Clutter.BinLayout(), width: g.ringSize, height: g.ringSize});
            const percent = key => {
                const w = windows.find(w => w.id === key);
                return w ? dockPercent(w.percentRemaining, s.usageDisplay) : null;
            };
            const outer = quotaRing(id, percent('session'), 'qw-dock-ring');
            outer.set_size(g.ringSize, g.ringSize);
            face.add_child(outer);
            if (percent('weekly') !== null) {
                const inner = quotaRing(id, percent('weekly'), 'qw-dock-ring');
                inner.set_size(g.ringSize * 0.72, g.ringSize * 0.72);
                inner.x_align = Clutter.ActorAlign.CENTER;
                face.add_child(inner);
            }
            const value = label(tight ? String(dockPercent(tight.percentRemaining, s.usageDisplay)) : '—',
                `qw-ring-value ${tight?.tone ?? 'qw-muted'}`);
            value.x_align = Clutter.ActorAlign.CENTER;
            face.add_child(value);
            const badge = (text, cls, x, y) => {
                const actor = label(text, cls);
                actor.x_expand = true;
                actor.y_expand = true;
                actor.x_align = x;
                actor.y_align = y;
                face.add_child(actor);
            };
            if (tight?.mark) badge(tight.mark, `qw-ring-status ${tight.tone}`, Clutter.ActorAlign.END, Clutter.ActorAlign.START);
            if (running) badge('●', 'qw-ring-live qw-live-text', Clutter.ActorAlign.START, Clutter.ActorAlign.START);
            if (!g.showCodes && tight?.id === 'weekly')
                badge('W', 'qw-ring-week', Clutter.ActorAlign.END, Clutter.ActorAlign.END);
            column.add_child(face);
            if (g.showCodes) {
                const code = label(PROVIDER_CODES[id] + (tight?.id === 'weekly' ? ' W' : ''), `qw-ring-code qw-p-${id}`);
                code.set_height(g.codeHeight);
                column.add_child(code);
            }
            button.set_child(column);
            overlay.group.add_child(button);
        }
        overlay.show();
    }

    _horizontalQuota(ids) {
        const renderQuotaTier = (tier) => {
            this._indicator.destroy_all_children();
            ids.forEach((id, idx) => {
                if (idx > 0)
                    this._indicator.add_child(new St.Widget({style_class: 'qw-sep', y_expand: true}));
                const unit = this._quotaUnit(id, tier);
                this._indicator.add_child(unit);
                this._alignRows(unit);
            });
        };
        const maxW = this._quotaWidth || 0;
        for (const tier of densityTiers(this._settings.dockDensity, this._widgetHeight)) {
            if (tier === 'minimal') {
                this._indicator.destroy_all_children();
                this._indicator.add_style_class_name('qw-minimal');
                for (const id of ids) {
                    const limit = this._quotaWindows(id).sort((a, b) => a.percentRemaining - b.percentRemaining)[0];
                    const value = limit ? dockQuotaLabel(limit.percentRemaining, this._settings) : '—';
                    const tone = limit ? quotaTone(id, limit, this._alerts, this._settings.lowQuotaPercent) : 'qw-muted';
                    const item = label(`${PROVIDER_GLYPHS[id]} ${value}`, `qw-minimal-value ${tone}`);
                    item.x_expand = true;
                    this._indicator.add_child(item);
                }
                break;
            }
            renderQuotaTier(tier);
            if (maxW <= 0) break;
            // Đo nội dung tự nhiên. Actor đã được set_size nên luôn trả về bề rộng cố định.
            const children = this._indicator.get_children();
            const node = this._indicator.get_theme_node();
            const needed = children.reduce((w, child) => w + child.get_preferred_width(-1)[1], 0)
                + node.get_horizontal_padding() + 2 + (children.length - 1) * node.get_length('spacing');
            if (needed <= maxW) break;
        }
    }

    // Một thanh gộp ở giữa cạnh dưới, dùng khi Dock ở cạnh trái hoặc phải.
    // Hết chỗ thì bỏ lần lượt: hoạt động phiên, hạn mức thứ hai, tên và giờ cấp lại.
    _renderBar(ids) {
        const bar = this._indicator;
        this._auxIndicator.hide();
        bar.remove_style_class_name('qw-minimal');
        bar.destroy_all_children();
        if (!this._slots) return;
        const place = box => {
            bar.set_position(box.x, box.y);
            bar.set_size(box.width, box.height);
            bar.show();
        };
        if (!ids.length) {
            this._appliedStyle = null;
            bar.set_style(null);
            bar.remove_style_class_name('qw-bar');
            bar.add_style_class_name('quota-pulse-collapsed');
            place(barPlacement(this._slots, 120, 4));
            return;
        }
        bar.accessible_name = ['Quota Pulse', ...ids.map(id => spokenQuota(
            quotaState(id, this._quotas.get(id), this._settings, this._alerts),
            isRunning(id, this._recentSessions), this._settings))].join('. ');
        bar.remove_style_class_name('quota-pulse-collapsed');
        bar.add_style_class_name('qw-bar');
        const room = barPlacement(this._slots, Infinity).width;
        let needed = 0;
        for (let tier = {compact: 1, minimal: 3}[this._settings.dockDensity] ?? 0; tier < 4; tier++) {
            bar.destroy_all_children();
            ids.forEach((id, i) => {
                if (i) bar.add_child(new St.Widget({style_class: 'qw-sep', y_expand: true}));
                bar.add_child(this._barUnit(id, tier));
            });
            if (tier === 0) {
                bar.add_child(new St.Widget({style_class: 'qw-sep', y_expand: true}));
                bar.add_child(this._barActivity(ids[0]));
            }
            const children = bar.get_children();
            const node = bar.get_theme_node();
            needed = children.reduce((w, child) => w + child.get_preferred_width(-1)[1], 0)
                + node.get_horizontal_padding() + 2 + (children.length - 1) * node.get_length('spacing');
            if (needed <= room) break;
        }
        place(barPlacement(this._slots, needed));
        if (this._preview) this._showPreview();
    }

    _barUnit(id, tier) {
        const s = this._settings;
        const vi = s.language === 'vi';
        const {name, windows, tight} = quotaState(id, this._quotas.get(id), s, this._alerts);
        const unit = new St.BoxLayout({style_class: 'qw-unit'});
        const ring = new St.Widget({layout_manager: new Clutter.BinLayout(), y_align: Clutter.ActorAlign.CENTER});
        ring.add_child(quotaRing(id, tight ? dockPercent(tight.percentRemaining, s.usageDisplay) : null, 'qw-bar-ring'));
        const value = label(tight ? String(dockPercent(tight.percentRemaining, s.usageDisplay)) : '—',
            `qw-bar-value ${tight ? tight.tone : 'qw-muted'}`);
        value.x_expand = value.y_expand = true;
        value.x_align = Clutter.ActorAlign.CENTER;
        ring.add_child(value);
        unit.add_child(ring);
        if (tier === 3) {
            unit.add_child(label((tight?.mark ?? '') + PROVIDER_CODES[id], `qw-bar-detail ${tight?.tone || 'qw-muted'}`));
            return unit;
        }
        const lines = new St.BoxLayout({vertical: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'qw-act-lines'});
        lines.add_child(label(name, 'qw-bar-name'));
        const detail = new St.BoxLayout();
        if (tight) {
            // Mục đầu nói rõ số trong vòng thuộc hạn mức nào.
            const caption = w => w.id === 'session' ? '5H' : vi ? 'Tuần' : 'Week';
            const word = s.usageDisplay === 'used' ? (vi ? 'đã dùng' : 'used') : (vi ? 'còn' : 'left');
            const when = tight.depletes
                ? (vi ? 'hết sau ~' : 'out in ~') + formatReset(new Date(tight.depletes).toISOString())
                : formatReset(tight.resetsAt, s.resetDisplay, Date.now(), tight.id, s.language);
            detail.add_child(label([tight.mark, caption(tight), word].filter(Boolean).join(' ') + (when ? ` · ${when}` : ''),
                `qw-bar-detail ${tight.tone || 'qw-muted'}`));
            const other = tier < 2 && windows.find(w => w.id !== tight.id);
            if (other) {
                detail.add_child(label(' · ', 'qw-bar-detail qw-muted'));
                detail.add_child(label([other.mark, caption(other), dockQuotaLabel(other.percentRemaining, s, true)].filter(Boolean).join(' '),
                    `qw-bar-detail ${other.tone || 'qw-muted'}`));
            }
        } else {
            detail.add_child(label(vi ? 'Thiếu dữ liệu mới' : 'No fresh data', 'qw-bar-detail qw-muted'));
        }
        lines.add_child(detail);
        unit.add_child(lines);
        return unit;
    }

    _barActivity(leadId) {
        const vi = this._settings.language === 'vi';
        const info = compactSessionActivity(this._recentSessions, this._settings, leadId, this._quotas.get(leadId));
        const name = PROVIDER_NAMES[info.provider];
        // Không dùng vàng ở đây: vàng và đỏ chỉ dành cho quota.
        const running = isRunning(info.provider, this._recentSessions) && info.working;
        const state = running ? (vi ? `● ${name} đang chạy` : `● ${name} running`)
            : info.status === 'waiting' ? (vi ? `◦ ${name} đang chờ` : `◦ ${name} waiting`) : info.session ? name : info.bot;
        const cache = info.session ? compactTempLines(info.session, this._settings).top.split(' · ')[0] : '';
        const lines = new St.BoxLayout({vertical: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'qw-act-lines qw-bar-activity'});
        lines.add_child(label(info.top, 'qw-bar-name'));
        const detail = new St.BoxLayout();
        detail.add_child(label(state, `qw-bar-detail ${running ? 'qw-live-text' : 'qw-muted'}`));
        if (cache) detail.add_child(label(` · ${cache}`, 'qw-bar-detail qw-muted'));
        lines.add_child(detail);
        return lines;
    }

    _tempBlock(temp) {
        const lines = new St.BoxLayout({vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'qw-act-lines'});
        const tone = temp.warn ? 'qw-warn-text' : temp.state === 'HOT' ? 'qw-hot-text'
            : temp.state === 'WARM' ? 'qw-warm-text' : '';
        lines.add_child(label(temp.top, `qw-act-top ${tone}`));
        lines.add_child(label(temp.bot, 'qw-act-bot qw-muted'));
        return lines;
    }

    _activityBlock(actInfo) {
        const box = new St.BoxLayout({x_expand: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'qw-act-box'});
        const glyph = PROVIDER_GLYPHS[actInfo.provider] ?? '●';
        const badgeCls = `qw-act-badge qw-p-${actInfo.provider || 'codex'} qw-st-${actInfo.status || 'idle'}`;
        box.add_child(label(glyph, badgeCls));

        const lines = new St.BoxLayout({vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'qw-act-lines'});
        const tone = actInfo.working ? 'qw-live-text' : actInfo.warn ? 'qw-warn-text' : 'qw-muted';
        lines.add_child(label(actInfo.top, 'qw-act-top'));
        lines.add_child(label(actInfo.bot, `qw-act-bot ${tone}`));
        box.add_child(lines);
        return box;
    }

    _quotaWindows(id) {
        return dockWindows(this._quotas.get(id));
    }

    _quotaUnit(id, tier = 'full') {
        const wide = tier === 'full';
        const unit = new St.BoxLayout({style_class: 'qw-unit', x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        const markCls = id === this._focus ? 'qw-mark qw-mark-hot' : 'qw-mark';
        const nameText = wide ? (PROVIDER_NAMES[id] ?? id) : (PROVIDER_CODES[id] ?? id.toUpperCase().slice(0, 3));
        unit.add_child(label(nameText, wide ? `${markCls} qw-mark-wide` : markCls));

        const rows = new St.BoxLayout({vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'qw-rows'});
        const windows = this._quotaWindows(id);

        if (!windows.length) {
            rows.add_child(label(this._settings.language === 'vi' ? 'Thiếu dữ liệu' : 'No data', 'qw-act-top qw-muted'));
            rows.add_child(label(id === 'antigravity' ? 'CLI agy /usage' : (PROVIDER_NAMES[id] ?? id), 'qw-act-bot qw-muted'));
        } else {
            for (const limit of windows.slice(0, 2))
                rows.add_child(this._limitRow(id, limit, tier));
        }
        unit.add_child(rows);
        return unit;
    }

    // Gọi sau khi unit đã nằm trong widget. Trước đó CSS chưa áp dụng nên chữ đo ra rộng hơn thật.
    _alignRows(unit) {
        const cells = unit.get_last_child().get_children()
            .filter(row => row.has_style_class_name('qw-limit-row')).map(row => row.get_children());
        for (const column of cells.length ? [0, 2] : []) {
            const width = Math.max(...cells.map(row => row[column].get_preferred_width(-1)[1]));
            for (const row of cells) row[column].set_width(width);
        }
    }

    _limitRow(id, limit, tier = 'full') {
        const tone = quotaTone(id, limit, this._alerts, this._settings.lowQuotaPercent);
        const wide = tier === 'full';
        const displayPct = dockPercent(limit.percentRemaining, this._settings.usageDisplay);
        const caption = dockCaption(limit, tier, this._settings);
        const pacing = this._settings.showPacing ? pacingFraction(limit.id, limit.resetsAt, this._settings.usageDisplay) : null;
        const isPaper = this._widgetTheme === 'paper';

        const row = new St.BoxLayout({style_class: 'qw-limit-row', x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        row.add_child(label(caption, wide ? 'qw-key qw-key-wide' : 'qw-key'));

        const track = quotaTrack(displayPct, tone, pacing, isPaper);
        row.add_child(track);

        const pctCls = tone ? `qw-pct ${tone}` : 'qw-pct';
        row.add_child(label(dockQuotaLabel(limit.percentRemaining, this._settings, !wide), pctCls));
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
