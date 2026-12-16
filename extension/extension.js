import {QuickActions} from './quick.mjs';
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
    densityTiers,
    dockPalette,
    previewPosition,
    quotaPreview,
    quotaLabel,
    widgetMonitor,
    adaptiveBorderRadius,
    collapsedPlacement,
    compactSessionActivity,
    compactTempLines,
    dockActorBounds,
    dockOnMonitor,
    fitMinimal,
    focusState,
    formatCompactTokens,
    formatReset,
    isPopupWindow,
    normalizeSettings,
    pacingFraction,
    placementForSide,
    providerForWindow,
    quotasFromSnapshot,
    quotaTone,
    sideAtPoint,
    snapshotIsFresh,
    slotsForDock,
    splitPlacements,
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

function label(text, styleClass) {
    const actor = new St.Label({text, style_class: styleClass, y_align: Clutter.ActorAlign.CENTER});
    actor.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    return actor;
}

export default class QuotaWidgetDock extends Extension {
    enable() {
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
        this._quotaCompact = this._auxCompact = 0;
        for (const actor of [this._indicator, this._auxIndicator])
            actor.connect('notify::hover', () => {
                if (this._slots?.vertical) this._queuePlacement();
            });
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

        Main.layoutManager.addChrome(this._indicator, {affectsInputRegion: true, trackFullscreen: true});
        Main.layoutManager.addChrome(this._auxIndicator, {affectsInputRegion: true, trackFullscreen: true});
        this._applyTheme();
        this._onFocusChanged();
        this._readSnapshot();
        try {
            this._quick = new QuickActions(() => ({
                settings:this._settings, quotas:this._quotas,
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
        if (!this._settings.hoverPreview || !this._indicator?.hover || this._drag) return;
        this._previewDelay = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 350, () => {
            this._previewDelay = 0;
            this._showPreview();
            return GLib.SOURCE_REMOVE;
        });
    }

    _showPreview() {
        const actor = this._indicator;
        const ids = visibleProviders(this._focus, this._lastProvider, this._settings);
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
        preview.set_position(...previewPosition(this._workArea, actor, this._slots.edge, width, height));
    }

    disable() {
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
            this._topMargin = null;
            this._dock = null;
            this._dockSignals = [];
            this._lastVisibleDockBounds = null;
            this._lastVisibleDockKey = null;
            this._queuePlacement();
        })]);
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
        const radius = adaptiveBorderRadius(rawRadius, height);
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
        if (this._layoutIdle || !this._indicator) return;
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
        const dock = Main.layoutManager.uiGroup.get_children().find(actor =>
            actor.name === 'dashtodockContainer' &&
            actor.monitorIndex === index &&
            DOCK_EDGES[actor._position]);
        this._watchDock(dock ?? null);
        const edge = DOCK_EDGES[dock?._position];
        const workArea = layout.getWorkAreaForMonitor(index);
        this._workArea = workArea;
        const panel = index === layout.primaryIndex ? dockActorBounds(layout.panelBox) : null;
        this._syncTopMargin(dock, monitor, panel);
        const panelBottom = panel?.y2;
        const minHeight = this._slots?.vertical ? 44 : this._contentMinHeight();
        this._slots = slotsForDock(monitor, this._dockBounds(dock, monitor), {edge, workArea, panelBottom, minHeight});

        if (this._settings.showDockWidget === false) {
            this._indicator.hide();
            this._auxIndicator.hide();
            return;
        }

        const ids = visibleProviders(this._focus, this._lastProvider, this._settings);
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
                return {width: 0, compactHeight: 0};
            }
            // Sau khi kéo hoặc đổi cạnh, GNOME có thể giữ hover ở vị trí cũ.
            // Kiểm tra cả vùng đang mở để vẫn đọc được khi di chuột vào trong.
            let expand = false;
            if (this._slots.vertical && actor.hover && !this._drag?.started) {
                const [px, py] = global.get_pointer();
                const span = Math.max(box.width, actor.width);
                const start = edge === 'right' ? box.x + box.width - span : box.x;
                expand = px >= start && px < start + span && py >= box.y && py < box.y + box.height;
                if (!expand) actor.hover = false;
            }
            const room = edge === 'right' ? box.x + box.width - monitor.x : monitor.x + monitor.width - box.x;
            const width = expand ? Math.min(620, room) : box.width;
            const x = edge === 'right' ? box.x + box.width - width : box.x;
            actor.set_position(x, box.y);
            actor.set_size(width, box.height);
            actor.show();
            return {width, compactHeight: this._slots.vertical && !expand ? box.height : 0};
        };
        const mini = !this._slots.vertical && densityTiers(this._settings.dockDensity, this._slots.height)[0] === 'minimal';
        const q = place(this._indicator, mini ? fitMinimal(quota, 24 + 72 * ids.length) : quota);
        const a = place(this._auxIndicator, mini ? fitMinimal(aux, 206) : aux);
        if (this._preview) this._showPreview();
        if (this._widgetHeight !== this._slots.height ||
            this._quotaWidth !== q.width || this._auxWidth !== a.width ||
            this._quotaCompact !== q.compactHeight || this._auxCompact !== a.compactHeight) {
            this._widgetHeight = this._slots.height;
            this._quotaWidth = q.width;
            this._auxWidth = a.width;
            this._quotaCompact = q.compactHeight;
            this._auxCompact = a.compactHeight;
            this._render();
        }
    }

    _render() {
        if (this._quick?.menu.isOpen) this._quick.render();
        if (!this._indicator || !this._auxIndicator) return;
        if (this._settings.showDockWidget === false) {
            this._indicator.hide();
            this._auxIndicator.hide();
            return;
        }
        if (this._preview) this._showPreview();
        this._indicator.remove_style_class_name('qw-minimal');
        this._indicator.destroy_all_children();
        this._auxIndicator.destroy_all_children();

        const ids = visibleProviders(this._focus, this._lastProvider, this._settings);
        if (!ids.length) {
            this._indicator.remove_style_class_name('qw-vertical');
            this._indicator.add_style_class_name('quota-pulse-collapsed');
            return;
        }
        this._indicator.remove_style_class_name('quota-pulse-collapsed');

        for (const [actor, compact] of [[this._indicator, this._quotaCompact], [this._auxIndicator, this._auxCompact]]) {
            if (compact) actor.add_style_class_name('qw-vertical');
            else actor.remove_style_class_name('qw-vertical');
        }
        if (this._quotaCompact)
            this._verticalQuota(ids);
        else
            this._horizontalQuota(ids);

        const leadId = ids[0];
        const leadProvider = this._quotas.get(leadId);
        const actInfo = compactSessionActivity(this._recentSessions, this._settings, leadId, leadProvider);
        const temp = compactTempLines(actInfo.session, this._settings);

        if (this._auxCompact) {
            this._verticalActivity(actInfo, temp);
        } else if (this._settings.dockDensity === 'minimal' || this._widgetHeight < 46) {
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

    _horizontalQuota(ids) {
        const renderQuotaTier = (tier) => {
            this._indicator.destroy_all_children();
            ids.forEach((id, idx) => {
                if (idx > 0)
                    this._indicator.add_child(new St.Widget({style_class: 'qw-sep', y_expand: true}));
                this._indicator.add_child(this._quotaUnit(id, tier));
            });
        };
        const maxW = this._quotaWidth || 0;
        for (const tier of densityTiers(this._settings.dockDensity, this._widgetHeight)) {
            if (tier === 'minimal') {
                this._indicator.destroy_all_children();
                this._indicator.add_style_class_name('qw-minimal');
                for (const id of ids) {
                    const limit = this._quotaWindows(id).sort((a, b) => a.percentRemaining - b.percentRemaining)[0];
                    const value = limit ? quotaLabel(limit.percentRemaining, this._settings) : '—';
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

    _stack(actor, rows) {
        const stack = new St.BoxLayout({
            vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER,
            style_class: 'qw-stack',
        });
        for (const [text, tone] of rows)
            stack.add_child(label(text, `qw-stack-line ${tone ?? ''}`));
        actor.add_child(stack);
    }

    _verticalQuota(ids) {
        const rows = [];
        const capacity = Math.floor((this._quotaCompact - 10) / 14);
        const minimal = this._settings.dockDensity === 'minimal';
        const perProvider = minimal ? 1 : Math.floor(capacity / ids.length);
        for (const id of ids.slice(0, capacity)) {
            const windows = this._quotaWindows(id);
            if (minimal) windows.sort((a, b) => a.percentRemaining - b.percentRemaining);
            const code = minimal ? PROVIDER_GLYPHS[id] : PROVIDER_CODES[id];
            const name = this._quotaWidth >= 54 && id !== 'antigravity' ? PROVIDER_NAMES[id] : code;
            const tone = id === this._focus ? 'qw-live-text' : 'qw-muted';
            if (perProvider > 1) rows.push([name, tone]);
            if (!windows.length) {
                rows.push([perProvider > 1 ? '—' : `${code} —`, tone]);
                continue;
            }
            for (const w of windows.slice(0, perProvider >= 3 ? 2 : 1)) {
                const remaining = Math.max(0, Math.min(100, w.percentRemaining));
                const pct = quotaLabel(remaining, this._settings);
                const key = w.id === 'session' ? '5H' : w.id === 'weekly' ? 'WK' : String(w.id ?? '').slice(0, 2).toUpperCase();
                const prefix = perProvider < 2 ? code : this._quotaWidth >= 54 ? key : '';
                rows.push([prefix ? `${prefix} ${pct}` : `${pct}`, quotaTone(id, w, this._alerts, this._settings.lowQuotaPercent)]);
            }
        }
        this._stack(this._indicator, rows);
    }

    _verticalActivity(info, temp) {
        const rows = [];
        const capacity = Math.floor((this._auxCompact - 10) / 14);
        if (!info.session) {
            this._stack(this._auxIndicator, [[info.top, 'qw-muted'], ['—']]);
            return;
        }
        const s = info.session;
        const state = temp.state === 'COLD-RISK' ? 'RISK' : temp.state === 'OK' ? 'MIXED'
            : temp.state === 'READY' ? '—' : temp.state;
        const status = info.statusLabel;
        if (this._settings.dockDensity === 'minimal') {
            this._stack(this._auxIndicator, [[PROVIDER_CODES[info.provider]], [status], [state]]);
            return;
        }
        if (capacity >= 6) rows.push([info.top]);
        if (capacity >= 3) rows.push([PROVIDER_CODES[info.provider], 'qw-muted']);
        rows.push([status, info.working ? 'qw-live-text' : info.warn ? 'qw-warn-text' : '']);
        const cache = Number.isFinite(s.cacheHitPercent) && s.cacheHitPercent >= 0 && s.cacheHitPercent <= 100 ? Math.round(s.cacheHitPercent) + '%' : '';
        const tone = temp.warn ? 'qw-warn-text' : temp.state === 'HOT' ? 'qw-hot-text'
            : temp.state === 'WARM' ? 'qw-warm-text' : '';
        rows.push([state, tone]);
        if (capacity >= 4 && cache) rows.push([cache]);
        if (capacity >= 5 && Number.isFinite(s.tokensPerTurn) && s.tokensPerTurn >= 0) {
            if (capacity >= 7) rows.push(['BURN', 'qw-muted']);
            rows.push([formatCompactTokens(s.tokensPerTurn) + '/t']);
        }
        this._stack(this._auxIndicator, rows);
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
        const windows = this._quotas.get(id)?.windows;
        return Array.isArray(windows) ? windows.filter(w => Number.isFinite(w?.percentRemaining)) : [];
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

    _limitRow(id, limit, tier = 'full') {
        const tone = quotaTone(id, limit, this._alerts, this._settings.lowQuotaPercent);
        const wide = tier === 'full';
        const rem = Math.max(0, Math.min(100, limit.percentRemaining));
        const usedMode = this._settings.usageDisplay === 'used';
        const displayPct = Math.round(usedMode ? 100 - rem : rem);
        const shortName = wide
            ? (limit.id === 'session' ? '5H' : limit.id === 'weekly' ? (this._settings.language === 'vi' ? 'Tuần' : 'Week') : limit.id)
            : (limit.id === 'session' ? '5H' : limit.id === 'weekly' ? 'WK' : limit.id.slice(0, 2).toUpperCase());
        const resetTxt = !wide ? '' : formatReset(limit.resetsAt, this._settings.resetDisplay);
        const caption = resetTxt ? `${shortName} ${resetTxt}` : shortName;
        const pacing = this._settings.showPacing ? pacingFraction(limit.id, limit.resetsAt, this._settings.usageDisplay) : null;
        const isPaper = this._widgetTheme === 'paper';

        const row = new St.BoxLayout({style_class: 'qw-limit-row', x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        row.add_child(label(caption, wide ? 'qw-key qw-key-wide' : 'qw-key'));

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
            const color = tone === 'qw-pct-crit' ? [0.94, 0.27, 0.27]
                : tone === 'qw-pct-warn' ? [0.98, 0.45, 0.09]
                    : isPaper ? [0.15, 0.15, 0.17] : [0.89, 0.89, 0.91];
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

        const pctCls = tone ? `qw-pct ${tone}` : 'qw-pct';
        row.add_child(label(quotaLabel(rem, this._settings), pctCls));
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
