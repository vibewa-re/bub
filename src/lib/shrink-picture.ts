/** Twice the largest size bub shows pictures at, for sharp screens. */
const SIZE = 256;

/**
 * Cuts a picture to a square and scales it down. The new file also lacks what cameras add, such as
 * where a photo was taken. Fails for files the browser can't show.
 */
export async function shrinkPicture(file: File): Promise<Blob> {
	const url = URL.createObjectURL(file);
	try {
		const image = new Image();
		image.src = url;
		await image.decode();
		const { naturalWidth: width, naturalHeight: height } = image;
		const side = Math.min(width, height);
		if (side === 0) throw new Error('The picture has no size.');

		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = Math.min(side, SIZE);
		const context = canvas.getContext('2d')!;
		context.imageSmoothingQuality = 'high';
		context.drawImage(
			image,
			(width - side) / 2,
			(height - side) / 2,
			side,
			side,
			0,
			0,
			canvas.width,
			canvas.height
		);
		// Browsers that can't write WebP make a PNG instead.
		const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.9));
		if (!blob) throw new Error("The picture couldn't be written.");
		return blob;
	} finally {
		URL.revokeObjectURL(url);
	}
}
