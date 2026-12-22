export type OmrStatus = 'RECOGNIZED' | 'BLANK' | 'AMBIGUOUS';
export type OmrAnswer = { itemId: number; grade: number | null | undefined; status: OmrStatus; confidence: number };
export type Question = { id: number; sortOrder: number };
export type Raster = { width: number; height: number; data: Uint8ClampedArray };
type Box = { x: number; y: number; w: number; h: number };
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const unsupported = () => new Error('Unsupported or poorly aligned answer table. Use a complete, upright, sharp single-page scan or review manually.');

/** Supports the existing axis-aligned boxed-choice layout; never guesses page-relative coordinates. */
export function recognizePaperPixels({ width, height, data }: Raster, questions: Question[], maximum: number): OmrAnswer[] {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 80 || height < 80 || width * height > 24_000_000 || data.length !== width * height * 4) throw unsupported();
    if (!Number.isInteger(maximum) || maximum < 0 || maximum > 100 || !questions.length || new Set(questions.map(q => q.id)).size !== questions.length) throw unsupported();
    const count = maximum + 2;
    const ink = new Uint8Array(width * height);
    for (let i = 0; i < ink.length; i++) {
        const alpha = data[i * 4 + 3] / 255;
        ink[i] = (data[i * 4] * .299 + data[i * 4 + 1] * .587 + data[i * 4 + 2] * .114) * alpha + 255 * (1 - alpha) < 190 ? 1 : 0;
    }
    // Enclosed white components reveal box interiors even when their printed digits are present.
    const visited = new Uint8Array(ink.length);
    const queue = new Int32Array(ink.length);
    const boxes: Box[] = [];
    for (let start = 0; start < ink.length; start++) {
        if (ink[start] || visited[start]) continue;
        let head = 0, tail = 1, left = width, right = 0, top = height, bottom = 0;
        queue[0] = start; visited[start] = 1;
        while (head < tail) {
            const p = queue[head++], x = p % width, y = Math.floor(p / width);
            left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
            for (const next of [x > 0 ? p - 1 : -1, x + 1 < width ? p + 1 : -1, y > 0 ? p - width : -1, y + 1 < height ? p + width : -1]) {
                if (next >= 0 && !ink[next] && !visited[next]) { visited[next] = 1; queue[tail++] = next; }
            }
        }
        const w = right - left + 1, h = bottom - top + 1;
        if (left > 0 && top > 0 && right < width - 1 && bottom < height - 1 && w >= 12 && h >= 12 && w < width / 12 && h < height / 8 && w / h > .65 && w / h < 1.5 && tail / (w * h) > .65) boxes.push({ x: left, y: top, w, h });
    }
    if (boxes.length < Math.max(3, count * .5)) throw unsupported();
    const bw = median(boxes.map(b => b.w)), bh = median(boxes.map(b => b.h));
    const similar = boxes.filter(b => Math.abs(b.w - bw) <= bw * .15 && Math.abs(b.h - bh) <= bh * .15);
    // Full-width table rules delimit questions independently of text height and page margins.
    const rules: Array<{ y: number; left: number; right: number }> = [];
    for (let y = 0; y < height; y++) {
        let left = -1;
        for (let x = 0; x <= width; x++) {
            if (x < width && ink[y * width + x]) { if (left < 0) left = x; }
            else if (left >= 0) {
                if (x - left > width * .55 && (!rules.length || y - rules[rules.length - 1].y > 2)) rules.push({ y, left, right: x - 1 });
                left = -1;
            }
        }
    }
    const regions = rules.slice(1).map((rule, i) => ({ top: rules[i].y, bottom: rule.y, boxes: similar.filter(b => b.y > rules[i].y && b.y + b.h < rule.y) })).filter(r => r.boxes.length >= Math.max(3, count * .5));
    if (!regions.length) throw unsupported();
    const templateX: number[] = [], templateY: number[] = [];
    for (const region of regions) for (const box of region.boxes) {
        if (!templateX.some(x => Math.abs(x - box.x) < bw * .2)) templateX.push(box.x);
        const offset = box.y - region.top;
        if (!templateY.some(y => Math.abs(y - offset) < bh * .2)) templateY.push(offset);
    }
    templateX.sort((a, b) => a - b); templateY.sort((a, b) => a - b);
    const ordered = [...questions].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
    for (const region of regions) {
        const xs = templateX, ys = templateY.map(y => region.top + y);
        const columns = Math.min(5, count);
        if (xs.length !== columns || ys.length !== Math.ceil(count / columns)) throw unsupported();
        if (ys[0] <= region.top || ys[ys.length - 1] + bh >= region.bottom) throw unsupported();
        if (xs.some((x, i) => i > 0 && (x - xs[i - 1] < bw * 1.02 || x - xs[i - 1] > bw * 1.5)) || ys.some((y, i) => i > 0 && (y - ys[i - 1] < bh * 1.02 || y - ys[i - 1] > bh * 1.5))) throw unsupported();
        if (region.boxes.some(b => {
            const column = xs.findIndex(x => Math.abs(b.x - x) < 2), row = ys.findIndex(y => Math.abs(b.y - y) < 2);
            return column < 0 || row < 0 || row * columns + column >= count;
        })) throw unsupported();
    }
    if (regions.length !== questions.length) throw new Error(`Question count mismatch: the scan has ${regions.length} answer rows, but the selected checklist has ${questions.length} questions. Select the matching checklist or upload its complete sheet. No grades were applied.`);
    return regions.map((region, index) => {
        const xs = templateX, ys = templateY.map(y => region.top + y);
        const columns = Math.min(5, count);
        const scores = Array.from({ length: count }, (_, option) => {
            const x = xs[option % columns], y = ys[Math.floor(option / columns)];
            let dark = 0;
            // Ignore borders and the central printed-label footprint. Retain peripheral ink,
            // including a small halo for off-centre marks, but never cross a neighbour's midpoint.
            for (let dy = -Math.floor(bh * .13); dy < bh * 1.13; dy++) for (let dx = -Math.floor(bw * .08); dx < bw * 1.08; dx++) {
                const px = Math.round(x + dx), py = Math.round(y + dy);
                if (px < 0 || py < 0 || px >= width || py >= height) throw unsupported();
                if (dx >= bw * .2 && dx <= bw * .8 && dy >= bh * .18 && dy <= bh * .82) continue;
                if (Math.abs(dx + 1) < 2 || Math.abs(dx - bw) < 2 || Math.abs(dy + 1) < 2 || Math.abs(dy - bh) < 2) continue;
                dark += ink[py * width + px];
            }
            return dark / (bw * bh);
        });
        const ranked = scores.map((score, option) => ({ score, option })).sort((a, b) => b.score - a.score);
        const best = ranked[0], second = ranked[1]?.score ?? 0;
        // Only immediate horizontal neighbours can receive spill from the same fill.
        // Keep distant or comparable marks ambiguous rather than picking the darkest.
        const adjacent = ranked[1] && Math.floor(best.option / columns) === Math.floor(ranked[1].option / columns) && Math.abs(best.option - ranked[1].option) === 1;
        const separation = adjacent ? .65 : .5;
        const status: OmrStatus = best.score >= .09 && second < best.score * separation ? 'RECOGNIZED' : best.score >= .035 ? 'AMBIGUOUS' : 'BLANK';
        return { itemId: ordered[index].id, grade: status === 'RECOGNIZED' ? best.option === count - 1 ? null : best.option : undefined, status, confidence: status === 'RECOGNIZED' ? Math.min(1, best.score - second) : 0 };
    });
}
