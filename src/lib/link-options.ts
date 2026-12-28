/** The options of a link as pages get them. The password itself never leaves the server. */
export type LinkOptions = {
	indexable: boolean;
	hasPassword: boolean;
	maxUses: number | null;
	uses: number;
	startsAt: Date | null;
	expiresAt: Date | null;
	expiredUrl: string | null;
};

/** One of the places where a link can be opened. */
export type LinkAddress = { domainId: string; hostname: string; path: string };

/** Whoever made a link. Has a picture only if the instance shows them. */
export type Creator = { name: string; avatar?: string };

export type LinkState = 'active' | 'archived' | 'scheduled' | 'expired' | 'used up';

/** Whether a link worked once but doesn't anymore. */
export const isOver = (state: LinkState) => state === 'expired' || state === 'used up';
