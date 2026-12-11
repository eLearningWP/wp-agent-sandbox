import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';

export async function runProcess( command, args, options = {} ) {
	return new Promise( ( resolve, reject ) => {
		const child = spawn( command, args, {
			cwd: options.cwd,
			env: { ...process.env, ...( options.env ?? {} ) },
			stdio: options.inherit ? 'inherit' : [ 'ignore', 'pipe', 'pipe' ],
		} );
		let stdout = '';
		let stderr = '';

		if ( ! options.inherit ) {
			child.stdout.on( 'data', ( chunk ) => {
				stdout += chunk;
				if ( options.stream ) {
					process.stdout.write( chunk );
				}
			} );
			child.stderr.on( 'data', ( chunk ) => {
				stderr += chunk;
				if ( options.stream ) {
					process.stderr.write( chunk );
				}
			} );
		}

		child.on( 'error', reject );
		child.on( 'close', ( exitCode ) => {
			const result = { exitCode: exitCode ?? 1, stdout, stderr };
			if ( 0 !== result.exitCode && ! options.allowFailure ) {
				reject( new Error( `${ command } ${ args.join( ' ' ) } failed (${ result.exitCode }): ${ stderr || stdout }`.trim() ) );
				return;
			}
			resolve( result );
		} );
	} );
}

export function isAlive( pid ) {
	if ( ! Number.isInteger( pid ) ) {
		return false;
	}
	try {
		process.kill( pid, 0 );
		return true;
	} catch {
		return false;
	}
}

/**
 * Stops a detached server: SIGTERM, then SIGKILL after two seconds.
 */
export async function stopProcess( pid ) {
	if ( ! isAlive( pid ) ) {
		return;
	}
	try {
		process.kill( pid, 'SIGTERM' );
	} catch {
		return;
	}
	for ( let attempt = 0; attempt < 20 && isAlive( pid ); attempt += 1 ) {
		await new Promise( ( resolve ) => setTimeout( resolve, 100 ) );
	}
	if ( isAlive( pid ) ) {
		process.kill( pid, 'SIGKILL' );
	}
}

/**
 * A stable fingerprint of when a process started, so a saved pid that the
 * operating system has reused for another program is not mistaken for ours.
 * Linux reads /proc; other systems ask ps. Returns null when unknown.
 */
export async function processStartTime( pid ) {
	if ( ! isAlive( pid ) ) {
		return null;
	}
	try {
		const stat = await readFile( `/proc/${ pid }/stat`, 'utf8' );
		// Field 22 (starttime) follows the parenthesised command name.
		return stat.slice( stat.lastIndexOf( ')' ) + 2 ).split( ' ' )[ 19 ] ?? null;
	} catch {}
	try {
		const result = await runProcess( 'ps', [ '-o', 'lstart=', '-p', String( pid ) ], { allowFailure: true } );
		return result.stdout.trim() || null;
	} catch {
		return null;
	}
}

/**
 * True when the pid in saved state is still the process the sandbox started.
 * State without a recorded start time (older versions) only checks the pid.
 */
export async function isSandboxProcess( state ) {
	if ( ! isAlive( state?.pid ) ) {
		return false;
	}
	if ( ! state.pidStartTime ) {
		return true;
	}
	return await processStartTime( state.pid ) === state.pidStartTime;
}

/**
 * Stops the server in saved state only if it is still the sandbox's process.
 */
export async function stopSandboxProcess( state ) {
	if ( await isSandboxProcess( state ) ) {
		await stopProcess( state.pid );
	}
}
