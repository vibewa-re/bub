/** Loads a picture and draws it on a canvas, at most `most` pixels wide and high. */
export async function drawPicture(src: string, most: number): Promise<HTMLCanvasElement> {
	const image = new Image();
	image.src = src;
	await image.decode();
	const { naturalWidth: width, naturalHeight: height } = image;
	const scale = Math.min(1, most / Math.max(width, height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.max(1, Math.round(width * scale));
	canvas.height = Math.max(1, Math.round(height * scale));
	const context = canvas.getContext('2d')!;
	context.imageSmoothingQuality = 'high';
	context.drawImage(image, 0, 0, canvas.width, canvas.height);
	return canvas;
}
