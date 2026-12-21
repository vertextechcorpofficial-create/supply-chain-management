export type OmrStatus = 'RECOGNIZED' | 'BLANK' | 'AMBIGUOUS';
export type OmrAnswer = { itemId: number; grade: number | null | undefined; status: OmrStatus; confidence: number };
type Question = { id: number; sortOrder: number };

function loadImage(file: File) {
    return new Promise<HTMLImageElement>((resolve, reject) => {
        const url = URL.createObjectURL(file); const image = new Image();
        image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
        image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('The scan image could not be decoded.')); };
        image.src = url;
    });
}

export async function recognizePaperPage(file: File, questions: Question[], maximum: number): Promise<OmrAnswer[]> {
    const image = await loadImage(file); const width = Math.max(1, image.naturalWidth); const height = Math.max(1, image.naturalHeight);
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Browser image processing is unavailable.');
    context.drawImage(image, 0, 0, width, height); const pixels = context.getImageData(0, 0, width, height).data;
    const options: Array<number | null> = Array.from({ length: Math.floor(maximum) + 1 }, (_, value) => value); options.push(null);
    const sample = (x: number, y: number) => { const radius = Math.max(4, Math.round(Math.min(width, height) * 0.008)); let dark = 0; let total = 0; for (let yy = Math.max(0, y - radius); yy <= Math.min(height - 1, y + radius); yy++) for (let xx = Math.max(0, x - radius); xx <= Math.min(width - 1, x + radius); xx++) { const index = (yy * width + xx) * 4; const luminance = pixels[index] * 0.299 + pixels[index + 1] * 0.587 + pixels[index + 2] * 0.114; if (luminance < 150) dark++; total++; } return total ? dark / total : 0; };
    const ordered = [...questions].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
    const optionStep = 0.28 / Math.max(1, options.length - 1);
    return ordered.map((question, index) => { const y = Math.round(height * (0.30 + ((index + 0.5) / Math.max(1, ordered.length)) * 0.60)); const scores = options.map((_, optionIndex) => sample(Math.round(width * (0.60 + optionIndex * optionStep)), y)); const ranked = scores.map((score, optionIndex) => ({ score, optionIndex })).sort((a, b) => b.score - a.score); const best = ranked[0]; const second = ranked[1]; if (!best || best.score < 0.16) return { itemId: question.id, grade: undefined, status: 'BLANK', confidence: best?.score ?? 0 }; if (second && second.score > 0.16 && best.score - second.score < 0.05) return { itemId: question.id, grade: undefined, status: 'AMBIGUOUS', confidence: best.score - second.score }; return { itemId: question.id, grade: best.optionIndex === options.length - 1 ? null : Number(best.optionIndex), status: 'RECOGNIZED', confidence: best.score }; });
}
