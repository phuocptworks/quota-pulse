import St from 'gi://St';
import Clutter from 'gi://Clutter';

const INK = {
    'qw-pct-crit': [[1, 0.53, 0.53], [0.71, 0.13, 0.21]],
    'qw-pct-warn': [[1, 0.81, 0.4], [0.46, 0.39, 0]],
    '': [[0.89, 0.89, 0.91], [0.15, 0.15, 0.17]],
};

// Thanh quota kèm vạch nhịp sử dụng. Màu theo trạng thái, không theo agent.
export function quotaTrack(percent, tone, pacing, light, styleClass = 'qw-track') {
    const track = new St.DrawingArea({style_class: styleClass, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
    track.connect('repaint', area => {
        const [w, h] = area.get_surface_size();
        const cr = area.get_context();
        const barY = Math.max(1, Math.floor((h - 5) / 2));
        const barH = Math.min(5, h - 2);

        if (light) cr.setSourceRGBA(0.09, 0.09, 0.11, 0.14);
        else cr.setSourceRGBA(1, 1, 1, 0.12);
        cr.rectangle(0, barY, w, barH);
        cr.fill();

        cr.setSourceRGBA(...INK[tone][light ? 1 : 0], 1);
        cr.rectangle(0, barY, (w * percent) / 100, barH);
        cr.fill();

        if (Number.isFinite(pacing)) {
            const px = Math.max(1, Math.min(w - 2, Math.round((w * pacing) / 100)));
            if (light) cr.setSourceRGBA(0.04, 0.04, 0.05, 0.95);
            else cr.setSourceRGBA(1, 1, 1, 0.95);
            cr.rectangle(px, 0, 1.5, h);
            cr.fill();
        }
        cr.$dispose();
    });
    return track;
}

// Vòng quota mang màu của agent (lấy từ CSS). `percent` là null khi thiếu dữ liệu.
export function quotaRing(id, percent, styleClass) {
    const ring = new St.DrawingArea({style_class: `${styleClass} qw-p-${id}`, y_align: Clutter.ActorAlign.CENTER});
    ring.connect('repaint', area => {
        const [w, h] = area.get_surface_size();
        const cr = area.get_context();
        const size = Math.min(w, h);
        const line = Math.max(2, size * 0.1);
        const {red, green, blue} = area.get_theme_node().get_foreground_color();
        cr.setLineWidth(line);
        cr.setSourceRGBA(0.55, 0.55, 0.58, 0.35);
        cr.arc(w / 2, h / 2, (size - line) / 2, 0, 2 * Math.PI);
        cr.stroke();
        // Ở 0% nét đầu tròn vẫn để lại một chấm nên bỏ hẳn.
        if (percent > 0) {
            cr.setLineCap(1);
            cr.setSourceRGBA(red / 255, green / 255, blue / 255, 1);
            cr.arc(w / 2, h / 2, (size - line) / 2, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * percent / 100);
            cr.stroke();
        }
        cr.$dispose();
    });
    return ring;
}
