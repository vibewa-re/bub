<script lang="ts">
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import { resolve } from '$app/paths';
	import { allows, withinRole, scopes } from '#lib/api/keys.ts';
	import CopyButton from '#lib/components/CopyButton.svelte';
	import CopyField from '#lib/components/CopyField.svelte';
	import Select from '#lib/components/Select.svelte';
	import { programLogos } from '#lib/logos.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let org = $derived(data.org.slug);
	/** What a program can do at most when this member connects it. */
	let reach = $derived(withinRole(scopes, data.role));

	type Step = {
		text: string;
		/** A command or a piece of configuration to copy. */
		code?: string;
		/** Opens the program with the address filled in. */
		link?: string;
	};
	type Program = { value: string; label: string; logo: string; steps: Step[] };

	const login = { text: 'Log in to bub when it opens in your browser, and allow the access.' };

	/** The programs that log in over OAuth on their own, and how to add bub to each. */
	let programs = $derived.by((): Program[] => {
		const url = data.address;
		const json = (value: unknown) => JSON.stringify(value, null, 2);
		return [
			{
				value: 'claude',
				label: 'Claude',
				logo: programLogos.claude,
				steps: [
					{
						text: 'Open the dialog for a custom connector, with the name and address filled in.',
						link: `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=bub&connectorUrl=${encodeURIComponent(url)}`
					},
					{
						text: 'Or add a custom connector yourself among the connectors of Claude, and paste the address.',
						code: url
					},
					{ text: 'Add the connector, choose Connect and log in to bub.' }
				]
			},
			{
				value: 'chatgpt',
				label: 'ChatGPT',
				logo: programLogos.openai,
				steps: [
					{
						text: 'Turn on developer mode in the settings of ChatGPT, where the apps and connectors are.'
					},
					{
						text: 'Add a custom MCP server there, with this address and OAuth as its authentication.',
						code: url
					},
					login
				]
			},
			{
				value: 'le-chat',
				label: 'Le Chat',
				logo: programLogos.mistral,
				steps: [
					{
						text: 'As an admin of your workspace, open Connectors and add a custom MCP connector with this address.',
						code: url
					},
					login
				]
			},
			{
				value: 'cursor',
				label: 'Cursor',
				logo: programLogos.cursor,
				steps: [
					{
						text: 'Open Cursor, which asks before it installs the server.',
						link: `cursor://anysphere.cursor-deeplink/mcp/install?name=bub&config=${encodeURIComponent(btoa(JSON.stringify({ url })))}`
					},
					{
						text: 'Or add this to ~/.cursor/mcp.json yourself.',
						code: json({ mcpServers: { bub: { url } } })
					},
					login
				]
			},
			{
				value: 'vscode',
				label: 'VS Code',
				logo: programLogos.vscode,
				steps: [
					{
						text: 'Open VS Code, which asks before it installs the server.',
						link: `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: 'bub', type: 'http', url }))}`
					},
					{
						text: 'Or add this to .vscode/mcp.json in your workspace yourself.',
						code: json({ servers: { bub: { type: 'http', url } } })
					},
					login
				]
			},
			{
				value: 'windsurf',
				label: 'Windsurf',
				logo: programLogos.windsurf,
				steps: [
					{
						text: 'Add this to ~/.codeium/windsurf/mcp_config.json.',
						code: json({ mcpServers: { bub: { serverUrl: url } } })
					},
					{ text: 'Refresh the MCP servers in the settings of Windsurf.' },
					login
				]
			},
			{
				value: 'claude-code',
				label: 'Claude Code',
				logo: programLogos.claudeCode,
				steps: [
					{ text: 'Add bub in a terminal.', code: `claude mcp add --transport http bub ${url}` },
					{ text: 'In Claude Code, run this and choose bub to log in.', code: '/mcp' }
				]
			},
			{
				value: 'codex',
				label: 'Codex',
				logo: programLogos.openai,
				steps: [
					{ text: 'Add bub in a terminal.', code: `codex mcp add bub --url ${url}` },
					{ text: 'Log in.', code: 'codex mcp login bub' }
				]
			},
			{
				value: 'gemini',
				label: 'Gemini CLI',
				logo: programLogos.gemini,
				steps: [
					{ text: 'Add bub in a terminal.', code: `gemini mcp add --transport http bub ${url}` },
					{ text: 'In Gemini CLI, run this to log in.', code: '/mcp auth bub' }
				]
			}
		];
	});

	const moment = new Intl.DateTimeFormat('en', {
		dateStyle: 'medium',
		timeStyle: 'short',
		timeZone: 'UTC'
	});

	let chosen = $state('claude');
	let program = $derived(programs.find(({ value }) => value === chosen) ?? programs[0]);
</script>

<svelte:head>
	<title>MCP · bub</title>
</svelte:head>

<div class="title"><h1>MCP</h1></div>

<div class="grid max-w-2xl gap-3">
	<p>
		AI assistants and other programs that speak the Model Context Protocol can work with the links
		of {data.org.name}: create and change them, sort them into folders and tags, and look at their
		clicks. Add this address to the program as a remote MCP server, which some call a connector:
	</p>
	<CopyField value={data.address} label="Address of the MCP server" />
</div>

<section class="section max-w-2xl">
	<h2>Connect a client</h2>
	<p>
		These log in on their own. Claude, ChatGPT and Le Chat connect from their servers, so they only
		reach a bub that is on the internet.
	</p>
	<div class="max-w-xs">
		<Select name="program" label="Program" options={programs} bind:value={chosen} />
	</div>
	<ol class="rows">
		{#each program.steps as { text, code, link }, at (program.value + at)}
			<li class="items-start! justify-start!">
				<span
					class="grid size-6 flex-none place-items-center rounded-full bg-muted text-sm font-semibold"
					aria-hidden="true"
				>
					{at + 1}
				</span>
				<div class="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-2">
					<p>{text}</p>
					{#if link}
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- another program -->
						<a class="button" href={link} target="_blank" rel="noreferrer">
							<ExternalLink />Add to {program.label}
						</a>
					{/if}
					{#if code}
						<div
							class="flex items-start gap-2 rounded-lg border border-field-line bg-black py-2 pr-2 pl-3"
						>
							<pre class="min-w-0 flex-1 overflow-x-auto py-0.5 font-mono text-sm"><code
									>{code}</code
								></pre>
							<CopyButton
								icon
								class="icon my-0 size-7 flex-none text-faded hover:text-ink"
								value={code}
								label={text}
							/>
						</div>
					{/if}
				</div>
			</li>
		{/each}
	</ol>
</section>

<section class="section max-w-2xl">
	<h2>Connected clients</h2>
	{#if data.clients.length > 0}
		<ul class="rows wrapping">
			{#each data.clients as client (client.id)}
				<li>
					<span class="min-w-0 wrap-anywhere">
						<strong class="font-semibold">{client.app}</strong>
						{#if client.member}for {client.member}{/if}
					</span>
					<span class="text-sm text-faded">
						{#if client.lastUsedAt}
							Last used on
							<time datetime={client.lastUsedAt.toISOString()}>
								{moment.format(client.lastUsedAt)} UTC
							</time>
						{:else}
							Never used
						{/if}
					</span>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="rounded-xl border border-line bg-field px-4 py-8 text-center">
			No client is connected.
		</p>
	{/if}
	<p class="hint">
		{#if data.org.canAdmin}
			Those of every member. Disconnect one under
			<a href={resolve('/o/[org]/settings/oauth-apps', { org })}>OAuth apps</a>.
		{:else}
			Those you connected. Disconnect one on <a href={resolve('/account')}>your account page</a>.
		{/if}
	</p>
</section>

<section class="section max-w-2xl">
	<h2>Logging in</h2>
	<p>
		The program opens bub in your browser, where you log in and choose {data.org.name}. From then on
		it acts in your name. It can do what you can as {data.role === 'viewer' ? 'a' : 'an'}
		{data.role}, or less if it asks for less, and it stops working when you leave the organization.
		You can take its access back on
		<a href={resolve('/account')}>your account page</a>{#if data.org.canAdmin}, and that of every
			member's programs under
			<a href={resolve('/o/[org]/settings/oauth-apps', { org })}>OAuth apps</a>{/if}.
	</p>
	<p>
		A program that can't open a browser can send an API key instead, as the header
		<code>Authorization: Bearer bub_…</code>.
		{#if data.org.canAdmin}
			Create one under <a href={resolve('/o/[org]/settings/api-keys', { org })}>API keys</a>.
		{:else}
			An admin of {data.org.name} can create one.
		{/if}
	</p>
</section>

<section class="section">
	<h2>Tools</h2>
	<p class="max-w-2xl">
		What a program finds here. It only gets the tools that its access reaches, so those you can't
		use yourself are marked.
	</p>
	<ul class="rows">
		{#each data.tools as { name, summary, scope } (name)}
			<li>
				<div class="grid min-w-0 leading-snug wrap-anywhere">
					<code class="font-semibold">{name}</code>
					<span class="text-sm">{summary}</span>
				</div>
				{#if !allows(reach, scope)}
					<span class="flex-none text-sm text-faded">Not as {data.role}</span>
				{/if}
			</li>
		{/each}
	</ul>
</section>
