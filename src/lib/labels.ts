/** The colours a tag can have. Each is a `--color-tag-*` in app.css. */
export const tagColors = [
	'red',
	'orange',
	'yellow',
	'green',
	'teal',
	'blue',
	'purple',
	'pink',
	'gray'
] as const;
export type TagColor = (typeof tagColors)[number];

export type Folder = { id: string; name: string };
export type Tag = { id: string; name: string; color: TagColor };

/** Stands for links without a folder, in addresses and forms. */
export const NO_FOLDER = 'none';
export const NO_FOLDER_NAME = 'Uncategorized';

/** How long the name of a folder or tag can be. */
export const MAX_LABEL_LENGTH = 50;
