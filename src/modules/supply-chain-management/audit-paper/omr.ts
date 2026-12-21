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
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    if (!width || !height || width * height > 24_000_000) throw new Error('Scan dimensions are unsupported (maximum 24 megapixels).');
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Browser image processing is unavailable.');
    context.drawImage(image, 0, 0);
    return recognizePaperPixels(context.getImageData(0, 0, width, height), questions, maximum);
}
