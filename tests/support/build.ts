import { execFileSync } from 'node:child_process';
import { productionEnvironment } from './environment.ts';

/** The tests run against the production build, so make sure it matches the sources. */
export default function build() {
	try {
		execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], {
			env: productionEnvironment({
				DATABASE_URL: ':memory:',
				ORIGIN: 'http://localhost',
				BETTER_AUTH_SECRET: 'only-used-while-building-for-tests'
			}),
			encoding: 'utf8',
			stdio: 'pipe'
		});
	} catch (cause) {
		const { stdout, stderr } = cause as { stdout: string; stderr: string };
		throw new Error(`The build failed.\n${stdout}\n${stderr}`, { cause });
	}
}
