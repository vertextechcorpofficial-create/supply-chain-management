import { recognizePaperPixels, type OmrAnswer, type Question } from './omr-engine';
export type { OmrAnswer, OmrStatus } from './omr-engine';

export async function recognizePaperPage(file: File, questions: Question[], maximum: number): Promise<OmrAnswer[]> {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const image = new Image();
        image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
        image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('The scan image could not be decoded.')); };
        image.src = url;
    });
    const sourceWidth = image.naturalWidth;
    const sourceHeight = image.naturalHeight;
    if (sourceWidth < 80 || sourceHeight < 80) throw new Error('Scan dimensions are unsupported (minimum 80 pixels per side).');
    // Preserve small choice boxes; bound the flood-fill's memory and CPU on large photos.
    const scale = Math.min(1, 2400 / Math.max(sourceWidth, sourceHeight), Math.sqrt(4_000_000 / (sourceWidth * sourceHeight)));
    const width = Math.round(sourceWidth * scale);
    const height = Math.round(sourceHeight * scale);
    if (!width || !height || width * height > 24_000_000) throw new Error('Scan dimensions are unsupported (maximum 24 megapixels).');
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Browser image processing is unavailable.');
    context.drawImage(image, 0, 0, width, height);
    return recognizePaperPixels(context.getImageData(0, 0, width, height), questions, maximum);
}
