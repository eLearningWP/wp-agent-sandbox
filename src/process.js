import { spawn } from 'node:child_process';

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
