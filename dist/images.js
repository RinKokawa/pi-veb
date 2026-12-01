import { Fault } from './fault.js';
export function imagesOf(input) {
    if (input === undefined)
        return;
    if (!Array.isArray(input) || input.length > 4)
        throw new Fault(400, '最多附加 4 张图片。');
    let total = 0;
    return input.map((image) => {
        if (!image ||
            typeof image.data !== 'string' ||
            !/^(?:image\/png|image\/jpeg|image\/webp)$/.test(image.mimeType) ||
            !image.data.length ||
            image.data.length % 4 !== 0 ||
            /[^A-Za-z0-9+/=]/.test(image.data))
            throw new Fault(400, '图片格式无效。');
        const bytes = Buffer.from(image.data, 'base64');
        total += bytes.length;
        if (total > 2 * 1024 * 1024)
            throw new Fault(413, '图片合计不能超过 2 MiB。');
        const valid = image.mimeType === 'image/png'
            ? bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
            : image.mimeType === 'image/jpeg'
                ? bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))
                : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
        if (!valid)
            throw new Fault(400, '图片类型与内容不符。');
        return { type: 'image', mimeType: image.mimeType, data: image.data };
    });
}
