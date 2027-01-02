/** Where the documentation in this repository can be read, as Markdown for programs too. */
const REPOSITORY = 'https://github.com/vibewa-re/bub/blob/main';
const RAW = 'https://raw.githubusercontent.com/vibewa-re/bub/main';

/** For people. */
export const WEBHOOK_DOCS = `${REPOSITORY}/docs/webhooks.md`;

/** For AI agents, which the MCP tool `get_guide` points to them. */
export const guides = [
	{
		url: `${RAW}/docs/webhooks.md`,
		about:
			'Receiving webhooks from bub: what requests contain, how to verify their signature, with ' +
			'code and an example to test with, and how bub retries. Read it before writing a receiver.'
	},
	{
		url: `${RAW}/README.md`,
		about:
			'What bub does and how to run it: domains, links, analytics, the API, OAuth apps and MCP.'
	}
];
export const RAW_WEBHOOK_DOCS = guides[0].url;
