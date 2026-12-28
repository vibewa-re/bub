<script lang="ts">
	import Select from '#lib/components/Select.svelte';

	let {
		domains,
		value = $bindable()
	}: {
		/** What can be mirrored. */
		domains: { id: string; hostname: string }[];
		/** The id of one of them, or 'none'. */
		value: string;
	} = $props();
</script>

<Select
	name="mirror"
	label="Mirror"
	bind:value
	options={[
		{ value: 'none', label: 'Off, it has its own links' },
		...domains.map(({ id, hostname }) => ({ value: id, label: hostname }))
	]}
/>
<small class="text-faded">
	A mirror opens every link of another domain and can't have links of its own
</small>
