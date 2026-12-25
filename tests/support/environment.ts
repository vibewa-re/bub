/** Vitest marks its processes as tests, which would switch off protections in Better Auth. */
export function productionEnvironment(values: Record<string, string>): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = { ...process.env, ...values };
	delete env.NODE_ENV;
	delete env.TEST;
	delete env.VITEST;
	return env;
}
